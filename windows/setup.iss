; Installatore per Windows (Inno Setup). Si installa per il solo utente, senza chiedere i permessi di amministratore.
#define Version GetEnv("IMGDOT_VERSION")
[Setup]
AppId={{B64A7F0E-6C0E-4B53-9A39-2D7F8A6B1D04}
AppName=imgDOT
AppVersion={#Version}
AppPublisher=imgDOT
DefaultDirName={localappdata}\Programs\imgDOT
DisableProgramGroupPage=yes
DisableDirPage=auto
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
OutputDir=..\dist
OutputBaseFilename=imgDOT-{#Version}-windows-setup
SetupIconFile=imgDOT.ico
UninstallDisplayIcon={app}\imgDOT.exe
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
[Languages]
Name: "en"; MessagesFile: "compiler:Default.isl"
Name: "it"; MessagesFile: "compiler:Languages\Italian.isl"
Name: "es"; MessagesFile: "compiler:Languages\Spanish.isl"
Name: "fr"; MessagesFile: "compiler:Languages\French.isl"
Name: "de"; MessagesFile: "compiler:Languages\German.isl"
[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"
[Files]
Source: "..\dist\imgDOT\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs
[Icons]
Name: "{autoprograms}\imgDOT"; Filename: "{app}\imgDOT.exe"
Name: "{autodesktop}\imgDOT"; Filename: "{app}\imgDOT.exe"; Tasks: desktopicon
[Run]
Filename: "{app}\imgDOT.exe"; Description: "{cm:LaunchProgram,imgDOT}"; Flags: nowait postinstall skipifsilent
; Immagini, modelli e addestramenti stanno in %LOCALAPPDATA%\imgDOT e non vengono toccati dalla disinstallazione.
