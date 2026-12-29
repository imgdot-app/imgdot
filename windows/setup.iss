; Installatore per Windows (Inno Setup). Si installa per il solo utente, senza chiedere i permessi di amministratore.
#define Version GetEnv("IMGDOT_VERSION")
[Setup]
AppId={{B64A7F0E-6C0E-4B53-9A39-2D7F8A6B1D04}
AppName=imgDOT
AppVersion={#Version}
AppPublisher=imgDOT
DefaultDirName={localappdata}\Programs\imgDOT
DisableProgramGroupPage=yes
DisableDirPage=yes
DisableWelcomePage=no
DisableReadyPage=yes
ShowLanguageDialog=auto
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
; Grafica dell'app, creata da brand/build-installer.mjs. Segue da sola il tema chiaro o scuro di Windows (serve Inno Setup 6.7).
WizardStyle=modern dynamic hidebevels
WizardBackColor=#fcfbf9
WizardBackColorDynamicDark=#0d0d0f
WizardBackImageFile=art\back-light.png
WizardBackImageFileDynamicDark=art\back-dark.png
WizardImageFile=art\panel-light.png
WizardImageFileDynamicDark=art\panel-dark.png
WizardImageBackColor=none
WizardImageBackColorDynamicDark=none
WizardSmallImageFile=art\mark.png
WizardSmallImageFileDynamicDark=art\mark.png
WizardSmallImageBackColor=none
WizardSmallImageBackColorDynamicDark=none
CloseApplications=yes
[Languages]
Name: "en"; MessagesFile: "compiler:Default.isl"
Name: "it"; MessagesFile: "compiler:Languages\Italian.isl"
Name: "es"; MessagesFile: "compiler:Languages\Spanish.isl"
Name: "fr"; MessagesFile: "compiler:Languages\French.isl"
Name: "de"; MessagesFile: "compiler:Languages\German.isl"
[Messages]
en.WelcomeLabel1=Your images, on your computer.
en.WelcomeLabel2=imgDOT creates images with artificial intelligence, with no account and no subscription.%n%nInstallation takes a minute. Then you choose the model that suits your computer.
en.FinishedHeadingLabel=All set.
en.FinishedLabel=Open imgDOT and describe an image the way you would to a friend.
en.FinishedLabelNoIcons=Open imgDOT and describe an image the way you would to a friend.
en.ClickFinish=
it.WelcomeLabel1=Le tue immagini, sul tuo computer.
it.WelcomeLabel2=imgDOT crea immagini con l’intelligenza artificiale, senza account e senza abbonamento.%n%nL’installazione dura un minuto. Poi scegli il modello adatto al tuo computer.
it.FinishedHeadingLabel=Tutto pronto.
it.FinishedLabel=Apri imgDOT e descrivi un’immagine come la racconteresti a qualcuno.
it.FinishedLabelNoIcons=Apri imgDOT e descrivi un’immagine come la racconteresti a qualcuno.
it.ClickFinish=
es.WelcomeLabel1=Tus imágenes, en tu ordenador.
es.WelcomeLabel2=imgDOT crea imágenes con inteligencia artificial, sin cuenta y sin suscripción.%n%nLa instalación dura un minuto. Después eliges el modelo adecuado para tu ordenador.
es.FinishedHeadingLabel=Todo listo.
es.FinishedLabel=Abre imgDOT y describe una imagen como se la contarías a alguien.
es.FinishedLabelNoIcons=Abre imgDOT y describe una imagen como se la contarías a alguien.
es.ClickFinish=
fr.WelcomeLabel1=Vos images, sur votre ordinateur.
fr.WelcomeLabel2=imgDOT crée des images avec l’intelligence artificielle, sans compte et sans abonnement.%n%nL’installation prend une minute. Vous choisissez ensuite le modèle adapté à votre ordinateur.
fr.FinishedHeadingLabel=Tout est prêt.
fr.FinishedLabel=Ouvrez imgDOT et décrivez une image comme vous la raconteriez à quelqu’un.
fr.FinishedLabelNoIcons=Ouvrez imgDOT et décrivez une image comme vous la raconteriez à quelqu’un.
fr.ClickFinish=
de.WelcomeLabel1=Deine Bilder, auf deinem Computer.
de.WelcomeLabel2=imgDOT erstellt Bilder mit künstlicher Intelligenz, ohne Konto und ohne Abo.%n%nDie Installation dauert eine Minute. Danach wählst du das Modell, das zu deinem Computer passt.
de.FinishedHeadingLabel=Alles bereit.
de.FinishedLabel=Öffne imgDOT und beschreibe ein Bild so, wie du es jemandem erzählen würdest.
de.FinishedLabelNoIcons=Öffne imgDOT und beschreibe ein Bild so, wie du es jemandem erzählen würdest.
de.ClickFinish=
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
