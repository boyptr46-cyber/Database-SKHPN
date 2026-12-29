Option Explicit
Dim fso, shell, appDir, cmdInstall, cmdRun, isRunning

Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
appDir = fso.GetParentFolderName(WScript.ScriptFullName)

' Pastikan Node.js terpasang
If shell.Run("cmd /c where node >nul 2>nul", 0, True) <> 0 Then
  MsgBox "Node.js belum terpasang di komputer ini." & vbCrLf & "Silakan install Node.js LTS dari https://nodejs.org terlebih dahulu.", vbCritical, "SIM-SKHPN BNNK Ciamis"
  WScript.Quit 1
End If

' Jika node_modules belum ada, jalankan npm install sekali secara tersembunyi (window style 0)
If Not fso.FolderExists(appDir & "\node_modules") Then
  cmdInstall = "cmd /c cd /d """ & appDir & """ && echo Menginstall paket pertama kali... && npm install"
  shell.Run cmdInstall, 0, True
End If

' Cek apakah server sudah berjalan di port 8884
isRunning = (shell.Run("cmd /c netstat -ano | findstr "":8884 "" | findstr LISTENING >nul 2>nul", 0, True) = 0)

If Not isRunning Then
  ' Jalankan server Node.js secara tersembunyi (0 = Hidden CMD)
  cmdRun = "cmd /c cd /d """ & appDir & """ && node src\server.js"
  shell.Run cmdRun, 0, False
  WScript.Sleep 2200
End If

' Buka aplikasi di browser default
shell.Run "http://localhost:8884", 1, False
