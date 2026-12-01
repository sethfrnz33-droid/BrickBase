package main
import("bytes";"encoding/binary";"os";"path/filepath";"strings";"testing";"unicode/utf16")
const header="[TunerStudio]\r\n signature = \"test\"\r\n[Constants]\r\n page = 2\r\n offsets = array, U16, 0, [256], \"\", 1, 0, 0, 65535, 0, noMsqSave\r\n[OutputChannels]\r\n ochGetCommand = \"A\"\r\n"
const defs=" scatteredOchGetCommand = \"g\"\r\n scatteredOffsetArray = offsets\r\n"
func TestCases(t *testing.T){
 cases:=[]struct{name,input,expect string;fail,changed bool}{
 {"commented branches",header+" ; scatteredOchGetCommand = 9\r\n ; scatteredOffsetArray = offsets\r\n ;#if CONN_SLOW\r\n ; scatteredGetEnabled = { 1 }\r\n ;#else\r\n ; scatteredGetEnabled = { 0 }\r\n ;#endif\r\n[Other]\r\n x=7"," scatteredGetEnabled = { 1 }\r\n ;#else",false,true},
 {"disabled",header+defs+" scatteredGetEnabled = { 0 } ; retain\r\n"," scatteredGetEnabled = { 1 } ; retain",false,true},
 {"already",header+defs+" scatteredGetEnabled = {1}\r\n","{1}",false,false},
 {"missing flag",header+defs+"[Other]\r\n x=7","scatteredGetEnabled = { 1 }\r\n[Other]",false,true},
 {"no trailing newline",header+strings.TrimRight(defs,"\r\n"),"offsets\r\nscatteredGetEnabled = { 1 }",false,true},
 {"guard",header+defs+"scatteredGetEnabled = { scatterRuntimeEnabled && (tsLocalCanId == tsCanId) }\r\n","{ tsLocalCanId == tsCanId }",false,true},
 {"unknown guard",header+defs+"scatteredGetEnabled = { unsafeUnknown }\r\n","",true,false},
 {"missing definitions",header,"",true,false},
 {"missing array",strings.Replace(header,"offsets = array","other = array",1)+defs,"",true,false},
 {"wrong array type",strings.Replace(header,"U16","U32",1)+defs,"",true,false},
 {"conflicting commands",header+defs+"scatteredOchGetCommand=9\r\n","",true,false},
 {"active conditional",header+defs+"#if X\r\nscatteredGetEnabled={0}\r\n#endif\r\n","",true,false},
 {"unrelated section",header+defs+"scatteredGetEnabled={0}\r\n[Other]\r\nscatteredGetEnabled={0}\r\n","[Other]\r\nscatteredGetEnabled={0}",false,true},
 {"escaped semicolon",header+strings.Replace(defs,"\"g\"","\"a;b\"",1)+"scatteredGetEnabled={0}\r\n","\"a;b\"",false,true},
 {"unresolved template",header+strings.Replace(defs,"\"g\"","@@COMMAND@@",1),"",true,false},
 {"legacy bytes",header+defs+"; Caf\xe9\r\nscatteredGetEnabled={0}\r\n","; Caf\xe9",false,true},
 }
 for _,c:=range cases{t.Run(c.name,func(t *testing.T){r,e:=patch([]byte(c.input));if(e!=nil)!=c.fail{t.Fatalf("unexpected error: %v",e)};if c.fail{return};if r.changed!=c.changed||!strings.Contains(string(r.data),c.expect){t.Fatalf("bad output %q",r.data)};r2,e:=patch(r.data);if e!=nil||r2.changed||!bytes.Equal(r2.data,r.data){t.Fatalf("not idempotent: %v",e)}})}
}
func TestEncoding(t *testing.T){s:=header+defs+"; 日本語\r\nscatteredGetEnabled={0}\r\n";for _,order:=range []binary.ByteOrder{binary.LittleEndian,binary.BigEndian}{u:=utf16.Encode([]rune(s));b:=make([]byte,2+2*len(u));order.PutUint16(b,0xfeff);for i,v:=range u{order.PutUint16(b[2+2*i:],v)};r,e:=patch(b);if e!=nil{t.Fatal(e)};d,_,e:=decode(r.data);if e!=nil||!strings.Contains(d,"日本語")||!bytes.Equal(b[:2],r.data[:2]){t.Fatal("encoding lost")}};b:=append([]byte{239,187,191},[]byte(s)...);r,e:=patch(b);if e!=nil||!bytes.HasPrefix(r.data,[]byte{239,187,191}){t.Fatal("BOM lost")}}
func TestFile(t *testing.T){p:=filepath.Join(t.TempDir(),"mainController.ini");raw:=[]byte(header+defs+"scatteredGetEnabled={0}\r\n");if e:=os.WriteFile(p,raw,0600);e!=nil{t.Fatal(e)};if _,e:=apply(p);e!=nil{t.Fatal(e)};backup,e:=os.ReadFile(p+".brick-scatter.bak");if e!=nil||!bytes.Equal(backup,raw){t.Fatal("backup mismatch")};if _,e=apply(p);e!=nil{t.Fatal(e)};if _,e=os.Stat(p+".brick-scatter.1.bak");!os.IsNotExist(e){t.Fatal("duplicate backup")};if e=os.WriteFile(p,raw,0600);e!=nil{t.Fatal(e)};if _,e=apply(p);e!=nil{t.Fatal(e)};if _,e=os.Stat(p+".brick-scatter.1.bak");e!=nil{t.Fatal(e)}}
func TestFailureLeavesFile(t *testing.T){p:=filepath.Join(t.TempDir(),"bad.ini");raw:=[]byte(header);os.WriteFile(p,raw,0600);if _,e:=apply(p);e==nil{t.Fatal("expected failure")};b,_:=os.ReadFile(p);if !bytes.Equal(b,raw){t.Fatal("changed")};if _,e:=os.Stat(p+".brick-scatter.bak");!os.IsNotExist(e){t.Fatal("backup unexpectedly exists")}}
