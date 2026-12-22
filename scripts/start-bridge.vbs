' Starts the Kotone bridge (node bridge.mjs) hidden. Logs go to logs\bridge.log.
Set fso = CreateObject("Scripting.FileSystemObject")
root = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
If Not fso.FolderExists(root & "\logs") Then fso.CreateFolder(root & "\logs")
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = root
sh.Run "cmd /c node bridge.mjs >> logs\bridge.log 2>&1", 0, False
