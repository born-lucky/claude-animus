' Starts the Kotone voice server (Kokoro TTS on :8766) hidden, using the repo's .venv.
Set fso = CreateObject("Scripting.FileSystemObject")
root = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = root
sh.Run """" & root & "\.venv\Scripts\pythonw.exe"" """ & root & "\voice_server.py""", 0, False
