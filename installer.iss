#define MyAppName "TingMuni"
#ifndef MyAppVersion
  #define MyAppVersion "1.0.0"
#endif
#ifndef MyAppVersion4
  #define MyAppVersion4 "1.0.0.0"
#endif
#define MyAppPublisher "Floatingice233"
#define MyAppExeName "TingMuni.exe"
#define MyAppURL "https://github.com/Floatingice233/DazePlayer"

[Setup]
AppId={{D6A3F0B8-4C2E-4E7B-9F1A-2B3C4D5E6F70}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}
AppUpdatesURL={#MyAppURL}
DefaultDirName={localappdata}\Programs\TingMuni
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=dist
OutputBaseFilename=TingMuni-Setup-{#MyAppVersion}
SetupIconFile=icons\app.ico
UninstallDisplayIcon={app}\TingMuni.exe
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
VersionInfoVersion={#MyAppVersion4}
VersionInfoProductVersion={#MyAppVersion}
VersionInfoProductName=TingMuni
VersionInfoDescription=TingMuni 安装程序
VersionInfoCompany={#MyAppPublisher}
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "chinesesimp"; MessagesFile: "tools\ChineseSimplified.isl"

[Tasks]
Name: "desktopicon"; Description: "创建桌面快捷方式"; GroupDescription: "附加任务："; Flags: checkedonce

[Files]
Source: "dist\TingMuni\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\TingMuni"; Filename: "{app}\TingMuni.exe"; IconFilename: "{app}\TingMuni.exe"
Name: "{group}\卸载 TingMuni"; Filename: "{uninstallexe}"
Name: "{userdesktop}\TingMuni"; Filename: "{app}\TingMuni.exe"; IconFilename: "{app}\TingMuni.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\TingMuni.exe"; Description: "运行 TingMuni"; Flags: nowait postinstall skipifsilent
