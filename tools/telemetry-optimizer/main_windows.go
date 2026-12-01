package main
import (
 "fmt"
 "os"
 "path/filepath"
 "runtime"
 "syscall"
 "unsafe"
)
var user32 = syscall.NewLazyDLL("user32.dll")
var comdlg = syscall.NewLazyDLL("comdlg32.dll")
var shell = syscall.NewLazyDLL("shell32.dll")
var messageBox = user32.NewProc("MessageBoxW")
var openFile = comdlg.NewProc("GetOpenFileNameW")
var dialogError = comdlg.NewProc("CommDlgExtendedError")
var folder = shell.NewProc("SHGetFolderPathW")
func ptr(s string) *uint16 { p,_:=syscall.UTF16PtrFromString(s);return p }
func msg(title,body string,flags uintptr) uintptr {
 r,_,_:=messageBox.Call(0,uintptr(unsafe.Pointer(ptr(body))),uintptr(unsafe.Pointer(ptr(title))),flags|0x00010000);return r
}
type ofn struct {
 size uint32
 owner,instance uintptr
 filter,custom *uint16
 maxCustom,filterIndex uint32
 file *uint16
 maxFile uint32
 fileTitle *uint16
 maxFileTitle uint32
 initial,title *uint16
 flags uint32
 fileOffset,fileExtension uint16
 defExt *uint16
 customData,hook uintptr
 template *uint16
 reserved uintptr
 reservedInt,flagsEx uint32
}
func initialDir() string {
 var buf [260]uint16
 r,_,_:=folder.Call(0,5,0,0,uintptr(unsafe.Pointer(&buf[0])))
 p:="";if r==0 {p=syscall.UTF16ToString(buf[:])}
 if p=="" {p=filepath.Join(os.Getenv("USERPROFILE"),"Documents")}
 project:=filepath.Join(p,"TunerStudioProjects")
 if st,e:=os.Stat(project);e==nil&&st.IsDir(){return project};return p
}
func selectINI()(string,error){
 var buf [32768]uint16
 filter:=[]uint16{'E','C','U',' ','I','N','I',' ','f','i','l','e','s',' ','(','*','.','i','n','i',')',0,'*','.','i','n','i',0,0}
 d:=ofn{filter:&filter[0],filterIndex:1,file:&buf[0],maxFile:uint32(len(buf)),initial:ptr(initialDir()),title:ptr("Select your TunerStudio project INI (projectCfg)"),flags:0x00080000|0x00001000|0x00000800|0x00000008|0x02000000,defExt:ptr("ini")}
 d.size=uint32(unsafe.Sizeof(d))
 r,_,_:=openFile.Call(uintptr(unsafe.Pointer(&d)))
 runtime.KeepAlive(d);runtime.KeepAlive(filter);runtime.KeepAlive(buf)
 if r==0 {code,_,_:=dialogError.Call();if code!=0{return "",fmt.Errorf("Windows file picker error 0x%X",code)};return "",nil}
 return syscall.UTF16ToString(buf[:]),nil
}
func main(){
 runtime.LockOSThread()
 const title="Brick ECU | Telemetry Scattering Optimizer"
 const instructions="Reduce wasted bandwidth by enabling TunerStudio's optimized scattered runtime reads where supported. TunerStudio requests the output channels currently needed for gauges, logging and tuning.\n\n1. Create and connect your ECU project in TunerStudio first, so it downloads the correct INI.\n2. Close TunerStudio.\n3. Select your project's INI, usually located at:\n   Documents\\TunerStudioProjects\\<project name>\\projectCfg\\mainController.ini\n   (the filename or project location may differ).\n\nThis tool checks the existing ECU definitions, backs up the original and enables scattered telemetry where supported. It does not connect to or flash the ECU. ECUs without scattering support are left unchanged.\n\nYou only need to use it again if you update ECU firmware, change projects or TunerStudio downloads/replaces the INI.\n\nClick OK to select the INI, or Cancel to exit."
 if msg(title,instructions,0x41)!=1{return}
 for {p,e:=selectINI();if e!=nil{msg(title,"FAILED\n\n"+e.Error(),0x10);return};if p==""{return}
 detail,e:=apply(p)
 if e!=nil{if msg(title,"FAILED / UNSUPPORTED\n\n"+e.Error()+"\n\nSelected file:\n"+p+"\n\nRetry to choose another INI, or Cancel to exit.",0x15)==4{continue};return}
 msg(title,"SUCCESS\n\n"+detail+"\n\nSelected file:\n"+p+"\n\nReopen TunerStudio. This verifies the INI edit only, not live ECU firmware support. If telemetry fails, close TunerStudio and restore the backup. Run this tool again only when a new INI replaces this one or you change projects.",0x40);return
 }
}
