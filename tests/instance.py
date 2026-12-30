"""Run inside an isolated Windows test profile with no real reader instances."""
import ctypes as c, subprocess, sys,time,os
from ctypes import wintypes as w
u=c.windll.user32
k=c.windll.kernel32
def run(path,expected,visible):
 lock=k.CreateMutexW(None,False,r'Local\MurekkepReader.Desktop')
 assert lock and k.GetLastError()!=183
 hwnd=0
 if visible:
  hwnd=u.CreateWindowExW(0,'STATIC','Pagina Noctis',0xcf0000,30,30,600,400,0,0,0,0)
  assert hwnd
  u.ShowWindow(hwnd,6)
  assert u.IsIconic(hwnd)
 proc=subprocess.Popen([os.path.abspath(path)])
 dialogs=[]
 titles=[]
 seen=set()
 @c.WINFUNCTYPE(w.BOOL,w.HWND,w.LPARAM)
 def inspect(win,_):
  pid=w.DWORD()
  u.GetWindowThreadProcessId(win,c.byref(pid))
  if pid.value!=proc.pid or not u.IsWindowVisible(win):return True
  if win in seen:return True
  seen.add(win)
  buf=c.create_unicode_buffer(512)
  u.GetWindowTextW(win,buf,512)
  title=buf.value
  child=u.FindWindowExW(win,0,'Static',None)
  while child:
   u.GetWindowTextW(child,buf,512)
   if buf.value:dialogs.append(buf.value.strip())
   child=u.FindWindowExW(win,child,'Static',None)
  titles.append(title)
  u.PostMessageW(win,0x10,0,0)
  return True
 try:
  deadline=time.time()+9
  while proc.poll() is None and time.time()<deadline:
   msg=w.MSG()
   while u.PeekMessageW(c.byref(msg),0,0,0,1):
    u.TranslateMessage(c.byref(msg)); u.DispatchMessageW(c.byref(msg))
   u.EnumWindows(inspect,0)
   time.sleep(.025)
  restored=bool(hwnd and not u.IsIconic(hwnd))
  print(path, 'show:', visible,'restored:',restored, 'exit', proc.poll(), 'dialogs:',titles,dialogs,flush=True)
  assert proc.poll()==0
  if expected:
   assert titles==[expected] and any(t.startswith(expected+' is already running.') for t in dialogs)
  else:assert not titles and restored
 finally:
  if proc.poll() is None:proc.kill();proc.wait()
  if hwnd:u.DestroyWindow(hwnd)
  k.CloseHandle(lock)
if len(sys.argv)>2:run(sys.argv[2],'Mürekkep',True)
run(sys.argv[1],None,True)
run(sys.argv[1],'Pagina Noctis',False)
