package main
import (
 "bytes"
 "encoding/binary"
 "fmt"
 "os"
 "path/filepath"
 "regexp"
 "strconv"
 "strings"
 "unicode/utf16"
)
type line struct{body,end string}
type entry struct{i int;key,val,prefix,suffix string;commented bool;depth int}
type result struct{data []byte;detail string;changed bool}
var sectionRE=regexp.MustCompile(`(?i)^\s*\[([^\]]+)\]\s*(?:;.*)?$`)
var keyRE=regexp.MustCompile(`(?i)^([ \t]*)(;[ \t]*)?([a-z_][a-z0-9_]*[ \t]*=[ \t]*)(.*)$`)
var nameRE=regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`)
var arrayRE=regexp.MustCompile(`(?i)^array\s*,\s*U16\s*,\s*[^,]+,\s*\[\s*([0-9]+)\s*\]\s*,`)
var cmdRE=regexp.MustCompile(`^(?:"(?:[^"\\]|\\.)+"|[0-9]+|0[xX][0-9a-fA-F]+)$`)
var knownGuard=regexp.MustCompile(`(?i)^\{\s*scatter(?:ed)?RuntimeEnabled\s*&&\s*\(\s*tsLocalCanId\s*==\s*tsCanId\s*\)\s*\}$`)
var localGuard=regexp.MustCompile(`(?i)^\{\s*\(?\s*tsLocalCanId\s*==\s*tsCanId\s*\)?\s*\}$`)
var knownToggle=regexp.MustCompile(`(?i)^\{\s*scatter(?:ed)?RuntimeEnabled\s*\}$`)
func split(s string)[]line{var a []line;for len(s)>0{i:=strings.IndexAny(s,"\r\n");if i<0{a=append(a,line{s,""});break};j:=i+1;if s[i]=='\r'&&j<len(s)&&s[j]=='\n'{j++};a=append(a,line{s[:i],s[i:j]});s=s[j:]};return a}
func value(s string)(string,string){quoted,escaped:=false,false;cut:=len(s);for i,c:=range s{if escaped{escaped=false;continue};if c=='\\'&&quoted{escaped=true;continue};if c=='"'{quoted=!quoted};if c==';'&&!quoted{cut=i;break}};v:=strings.TrimRight(s[:cut]," \t");return v,s[len(v):]}
func decode(b []byte)(string,func(string)[]byte,error){
 if len(b)>=2&&((b[0]==255&&b[1]==254)||(b[0]==254&&b[1]==255)){
 if len(b)%2!=0{return "",nil,fmt.Errorf("Malformed UTF-16 file")}
 var order binary.ByteOrder=binary.LittleEndian;if b[0]==254{order=binary.BigEndian}
 u:=make([]uint16,(len(b)-2)/2);for i:=range u{u[i]=order.Uint16(b[2+i*2:])};s:=string(utf16.Decode(u))
 if strings.ContainsRune(s,'\uFFFD'){return "",nil,fmt.Errorf("UTF-16 contains an invalid or replacement character; not modified")}
 return s,func(s string)[]byte{u:=utf16.Encode([]rune(s));o:=make([]byte,2+len(u)*2);copy(o,b[:2]);for i,v:=range u{order.PutUint16(o[2+i*2:],v)};return o},nil
 }
 bom:="";if bytes.HasPrefix(b,[]byte{239,187,191}){bom="\xef\xbb\xbf";b=b[3:]}
 if bytes.IndexByte(b,0)>=0{return "",nil,fmt.Errorf("File contains binary data or unsupported encoding")}
 return string(b),func(s string)[]byte{return []byte(bom+s)},nil
}
func patch(raw []byte)(result,error){
 s,encode,err:=decode(raw);if err!=nil{return result{},err};ls:=split(s);sec:="";depth,outputs,end,outputDepth:=0,0,-1,0
 var arrays []entry;fields:=map[string][]entry{};hasTS,includes:=false,false
 for i,l:=range ls{
 t:=strings.TrimSpace(l.body);low:=strings.ToLower(t);directive:=strings.Fields(low)
 if len(directive)>0{switch directive[0]{case "#if","#ifdef","#ifndef":depth++;case "#endif":depth--;if depth<0{return result{},fmt.Errorf("Unbalanced INI conditional at line %d",i+1)};case "#include":includes=true}}
 if m:=sectionRE.FindStringSubmatch(l.body);m!=nil{if sec=="outputchannels"{end=i};sec=strings.ToLower(strings.TrimSpace(m[1]));if sec=="tunerstudio"{hasTS=true};if sec=="outputchannels"{outputs++;outputDepth=depth;end=len(ls)};continue}
 m:=keyRE.FindStringSubmatch(l.body);if m==nil{continue};key:=strings.TrimSpace(strings.TrimSuffix(strings.TrimSpace(m[3]),"="));v,tail:=value(m[4]);e:=entry{i,key,strings.TrimSpace(v),m[1]+m[3],tail,m[2]!="",depth}
 if sec=="outputchannels"{switch strings.ToLower(key){case "scatteredochgetcommand","scatteredoffsetarray","scatteredgetenabled":fields[strings.ToLower(key)]=append(fields[strings.ToLower(key)],e)}}
 if sec=="constants"&&!e.commented{arrays=append(arrays,e)}
 }
 if depth!=0{return result{},fmt.Errorf("Unbalanced INI conditionals; not modified")}
 if !hasTS||outputs==0{return result{},fmt.Errorf("Not a complete TunerStudio ECU INI: missing [TunerStudio] or [OutputChannels]. Select the project's actual ECU definition")}
 if outputs!=1||outputDepth!=0{return result{},fmt.Errorf("Multiple or conditional [OutputChannels] sections; cannot identify a single safe definition")}
 pick:=func(k string)(entry,error){es:=fields[k];var active,comment []entry;for _,e:=range es{if e.commented{comment=append(comment,e)}else{active=append(active,e)}};if len(active)>0{if len(active)!=1||active[0].depth!=0{return entry{},fmt.Errorf("Ambiguous or conditional %s declarations; not modified",k)};return active[0],nil};if len(comment)!=1||comment[0].depth!=0{if len(comment)==0{return entry{},fmt.Errorf("Missing %s. This INI does not declare scattered telemetry (or defines it in an include); firmware support cannot be inferred",k)};return entry{},fmt.Errorf("Ambiguous commented %s declarations; not modified",k)};return comment[0],nil}
 cmd,err:=pick("scatteredochgetcommand");if err!=nil{return result{},err};off,err:=pick("scatteredoffsetarray");if err!=nil{return result{},err}
 if !cmdRE.MatchString(cmd.val){return result{},fmt.Errorf("Unsupported or unresolved scattered command at line %d: %s",cmd.i+1,cmd.val)}
 if !nameRE.MatchString(off.val){return result{},fmt.Errorf("Invalid or unresolved offset array name: %s",off.val)}
 n:=0;for _,a:=range arrays{if a.key==off.val{m:=arrayRE.FindStringSubmatch(a.val);if m==nil||a.depth!=0{return result{},fmt.Errorf("Offset array %s is conditional or is not a literal one-dimensional U16 array",off.val)};size,e:=strconv.Atoi(m[1]);if e!=nil||size<1{return result{},fmt.Errorf("Invalid offset array size")};n++}}
 if n!=1{return result{},fmt.Errorf("Expected one active U16 offset array named %s in [Constants], found %d; firmware support or an included definition could not be verified",off.val,n)}
 enable:=fields["scatteredgetenabled"];var active,comment []entry;for _,e:=range enable{if e.commented{comment=append(comment,e)}else{active=append(active,e)}}
 var target []entry
 if len(active)>0{target=active;for _,e:=range active{if e.depth!=0||len(active)>1{return result{},fmt.Errorf("Conditional or duplicate active scatteredGetEnabled definitions; not modified")}}}else if len(comment)>0{if len(comment)==1{target=comment}else{for _,e:=range comment{if constant(e.val)==1{target=append(target,e)}};if len(target)!=1{return result{},fmt.Errorf("Ambiguous commented enable expressions; not modified")};for _,e:=range comment{if constant(e.val)<0{return result{},fmt.Errorf("Multiple commented enable expressions include an unknown guard; not modified")}}};if target[0].depth!=0{return result{},fmt.Errorf("Enable expression is inside a conditional block; not modified")}}
 if len(target)==0&&includes{return result{},fmt.Errorf("Enable setting absent and INI uses includes; cannot rule out an included definition")}
 detail:="Scattered telemetry enabled in the INI."
 rewrite:=func(e entry,v string){ls[e.i].body=e.prefix+v+e.suffix}
 for _,e:=range target{v:=e.val;switch{case constant(v)>=0,knownToggle.MatchString(v):v="{ 1 }";case knownGuard.MatchString(v):v="{ tsLocalCanId == tsCanId }";detail="Scattered telemetry enabled for the local ECU; the existing CAN-ID restriction was preserved.";case localGuard.MatchString(v):detail="Scattered telemetry enabled for the local ECU; the existing CAN-ID restriction was preserved.";default:return result{},fmt.Errorf("Unrecognized firmware-specific enable condition at line %d: %s. No changes made; the tool will not override an unknown compatibility guard",e.i+1,v)};if e.commented||v!=e.val&&constant(e.val)!=1{rewrite(e,v)}}
 if cmd.commented{rewrite(cmd,cmd.val)};if off.commented{rewrite(off,off.val)}
 if len(target)==0{eol:=ls[cmd.i].end;if eol==""{eol="\r\n"};idx:=end;if idx==len(ls)&&idx>0&&ls[idx-1].end==""{ls[idx-1].end=eol};ls=append(ls,line{});copy(ls[idx+1:],ls[idx:]);ls[idx]=line{"scatteredGetEnabled = { 1 }",eol}}
 var b strings.Builder;for _,l:=range ls{b.WriteString(l.body);b.WriteString(l.end)};out:=encode(b.String());return result{out,detail,!bytes.Equal(raw,out)},nil
}
func constant(s string)int{s=strings.ToLower(strings.TrimSpace(s));if strings.HasPrefix(s,"{")&&strings.HasSuffix(s,"}"){s=strings.TrimSpace(s[1:len(s)-1])};switch s{case "1","true":return 1;case "0","false":return 0};return -1}
func apply(path string)(string,error){
 if !strings.EqualFold(filepath.Ext(path),".ini"){return "",fmt.Errorf("Select a file with an .ini extension")}
 info,e:=os.Lstat(path);if e!=nil{return "",e};if !info.Mode().IsRegular(){return "",fmt.Errorf("Select a regular INI file, not a link or directory")};if info.Size()>32<<20{return "",fmt.Errorf("INI exceeds 32 MB")};if info.Mode().Perm()&0200==0{return "",fmt.Errorf("INI is read-only; remove the read-only attribute or choose a writable project")}
 raw,e:=os.ReadFile(path);if e!=nil{return "",e};r,e:=patch(raw);if e!=nil{return "",e};if !r.changed{return "Already enabled. No changes or backup needed.\n"+r.detail,nil}
 check,e:=patch(r.data);if e!=nil||check.changed{return "",fmt.Errorf("Internal verification failed; original not changed")}
 dir:=filepath.Dir(path);tmp,e:=os.CreateTemp(dir,".brick-scatter-*.tmp");if e!=nil{return "",fmt.Errorf("Cannot create replacement: %w",e)};defer os.Remove(tmp.Name())
 _,e=tmp.Write(r.data);if e==nil{e=tmp.Sync()};ce:=tmp.Close();if e==nil{e=ce};if e!=nil{return "",fmt.Errorf("Cannot save replacement: %w",e)}
 if e=os.Chmod(tmp.Name(),info.Mode().Perm());e!=nil{return "",e};current,e:=os.ReadFile(path);if e!=nil||!bytes.Equal(raw,current){return "",fmt.Errorf("INI changed during processing; close TunerStudio and retry")}
 backup:=path+".brick-scatter.bak";for i:=1;;i++{f,err:=os.OpenFile(backup,os.O_WRONLY|os.O_CREATE|os.O_EXCL,0600);if os.IsExist(err){backup=fmt.Sprintf("%s.brick-scatter.%d.bak",path,i);continue};if err!=nil{return "",fmt.Errorf("Cannot create backup: %w",err)};_,err=f.Write(raw);if err==nil{err=f.Sync()};ce=f.Close();if err==nil{err=ce};if err!=nil{os.Remove(backup);return "",fmt.Errorf("Cannot save backup: %w",err)};break}
 old,e:=os.ReadFile(backup);if e!=nil||!bytes.Equal(old,raw){return "",fmt.Errorf("Backup verification failed; original not changed")};current,e=os.ReadFile(path);if e!=nil||!bytes.Equal(current,raw){return "",fmt.Errorf("INI changed before replacement; original not replaced. Backup: %s",backup)}
 if e=os.Rename(tmp.Name(),path);e!=nil{return "",fmt.Errorf("Cannot replace INI (close TunerStudio and check permissions): %w\nBackup: %s",e,backup)}
 saved,e:=os.ReadFile(path);if e!=nil||!bytes.Equal(saved,r.data){return "",fmt.Errorf("Saved file verification failed. Restore original from %s",backup)}
 return r.detail+"\n\nOriginal backup:\n"+backup,nil
}
