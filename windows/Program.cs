// Finestra nativa di imgDOT per Windows: avvia il server locale e mostra l'interfaccia in WebView2.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Net.Http;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Win32;

namespace ImgDot
{
    static class Program
    {
        [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
        [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int command);

        [STAThread]
        static void Main()
        {
            // Una sola finestra: aprire di nuovo l'app porta davanti quella già aperta.
            using (new Mutex(true, "imgDOT.app", out bool first))
            {
                if (!first)
                {
                    int me = Process.GetCurrentProcess().Id;
                    foreach (var p in Process.GetProcessesByName("imgDOT"))
                        if (p.Id != me && p.MainWindowHandle != IntPtr.Zero) { ShowWindow(p.MainWindowHandle, 9); SetForegroundWindow(p.MainWindowHandle); }
                    return;
                }
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.Run(new MainWindow());
            }
        }
    }

    sealed class MainWindow : Form
    {
        const int Port = 4188;
        static readonly Uri Base = new Uri($"http://127.0.0.1:{Port}/");
        static readonly string Home = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "imgDOT");
        [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);

        readonly WebView2 web = new WebView2 { Dock = DockStyle.Fill, Visible = false };
        Process server; // il suo stdin resta aperto finché vive l'app: se l'app termina, anche in crash, il server si spegne

        // Titolo e testo dei due errori possibili. L'interfaccia vera e propria ha i suoi testi in web/lang.
        static readonly Dictionary<string, string[]> Words = new Dictionary<string, string[]>
        {
            ["it"] = new[] { "imgDOT non si è avviato", "La porta 4188 potrebbe essere usata da un altro programma. Chiudilo e riprova.", "Manca Microsoft Edge WebView2. Installalo da questa pagina, poi riapri imgDOT." },
            ["en"] = new[] { "imgDOT didn’t start", "Port 4188 may be in use by another program. Close it and try again.", "Microsoft Edge WebView2 is missing. Install it from this page, then open imgDOT again." },
            ["es"] = new[] { "imgDOT no se ha iniciado", "Puede que otro programa esté usando el puerto 4188. Ciérralo e inténtalo de nuevo.", "Falta Microsoft Edge WebView2. Instálalo desde esta página y vuelve a abrir imgDOT." },
            ["fr"] = new[] { "imgDOT n’a pas démarré", "Le port 4188 est peut-être utilisé par un autre programme. Fermez-le et réessayez.", "Microsoft Edge WebView2 est manquant. Installez-le depuis cette page, puis rouvrez imgDOT." },
            ["de"] = new[] { "imgDOT wurde nicht gestartet", "Port 4188 wird möglicherweise von einem anderen Programm verwendet. Schließe es und versuche es erneut.", "Microsoft Edge WebView2 fehlt. Installiere es von dieser Seite und öffne imgDOT erneut." },
        };
        static string[] T => Words.TryGetValue(CultureInfo.CurrentUICulture.TwoLetterISOLanguageName, out var w) ? w : Words["en"];

        static bool Dark => Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize", "AppsUseLightTheme", 1) is int light && light == 0;

        public MainWindow()
        {
            Text = "imgDOT";
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            AutoScaleMode = AutoScaleMode.Dpi;
            ClientSize = new Size(1240, 820);
            MinimumSize = new Size(520, 600);
            StartPosition = FormStartPosition.CenterScreen;
            Controls.Add(web);
            Tint();
            SystemEvents.UserPreferenceChanged += OnTheme;
            Load += async (s, e) => await Start();
        }

        void OnTheme(object sender, UserPreferenceChangedEventArgs e) { if (e.Category == UserPreferenceCategory.General) Tint(); }

        /// Stesso fondo della pagina: nessun lampo bianco prima dell'apertura animata.
        void Tint()
        {
            BackColor = Dark ? Color.FromArgb(13, 13, 15) : Color.FromArgb(252, 251, 249);
            web.DefaultBackgroundColor = BackColor;
            int dark = Dark ? 1 : 0;
            DwmSetWindowAttribute(Handle, 20, ref dark, sizeof(int));
        }

        async Task Start()
        {
            try
            {
                if (!await Ping()) StartServer();
                var options = new CoreWebView2EnvironmentOptions("--autoplay-policy=no-user-gesture-required"); // la splash screen suona senza aspettare un clic
                await web.EnsureCoreWebView2Async(await CoreWebView2Environment.CreateAsync(null, Path.Combine(Home, "WebView2"), options));
            }
            catch (WebView2RuntimeNotFoundException)
            {
                Open("https://developer.microsoft.com/microsoft-edge/webview2/");
                Fail(T[2]);
                return;
            }
            catch (Exception e) { Fail(e.Message); return; }

            var core = web.CoreWebView2;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.IsZoomControlEnabled = false;
            // Nell'app resta solo l'interfaccia locale, i link esterni vanno al browser.
            core.NavigationStarting += (s, e) => { if (!Mine(e.Uri)) { e.Cancel = true; Open(e.Uri); } };
            core.NewWindowRequested += (s, e) => { e.Handled = true; Open(e.Uri); };
            core.DownloadStarting += Save;
            core.ProcessFailed += (s, e) => { if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited) core.Reload(); };
            core.NavigationCompleted += (s, e) => { web.Visible = true; web.Focus(); };

            for (int i = 0; i < 100; i++)
            {
                if (await Ping()) { core.Navigate(Base.ToString()); return; }
                await Task.Delay(200);
            }
            Fail(T[1]);
        }

        static bool Mine(string uri) => Uri.TryCreate(uri, UriKind.Absolute, out var u) && u.Scheme == "http" && u.Host == Base.Host && u.Port == Port;
        static void Open(string uri) { if (Uri.TryCreate(uri, UriKind.Absolute, out var u) && u.Scheme == "https") Process.Start(new ProcessStartInfo(u.AbsoluteUri) { UseShellExecute = true }); }

        /// Controlla che sulla porta risponda davvero imgDOT.
        static async Task<bool> Ping()
        {
            try
            {
                using (var http = new HttpClient { Timeout = TimeSpan.FromSeconds(1) })
                    return (await http.GetStringAsync(new Uri(Base, "api/status"))).Contains("\"engine\"");
            }
            catch { return false; }
        }

        void StartServer()
        {
            string root = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "app");
            var info = new ProcessStartInfo(Path.Combine(root, "node.exe"), "\"" + Path.Combine(root, "server", "server.mjs") + "\"")
            {
                UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true, WorkingDirectory = root,
            };
            info.EnvironmentVariables["IMGDOT_PORT"] = Port.ToString();
            info.EnvironmentVariables["IMGDOT_PARENT"] = "1";
            info.EnvironmentVariables["IMGDOT_HOME"] = Home;
            server = Process.Start(info);
        }

        /// Salvataggio di un'immagine: si sceglie dove, come nell'app per Mac.
        void Save(object sender, CoreWebView2DownloadStartingEventArgs e)
        {
            var wait = e.GetDeferral();
            e.Handled = true;
            BeginInvoke((Action)(() =>
            {
                try
                {
                    using (var panel = new SaveFileDialog { FileName = Path.GetFileName(e.ResultFilePath), Filter = "PNG|*.png", InitialDirectory = Path.GetDirectoryName(e.ResultFilePath) })
                    {
                        if (panel.ShowDialog(this) == DialogResult.OK) e.ResultFilePath = panel.FileName; else e.Cancel = true;
                    }
                }
                finally { wait.Complete(); }
            }));
        }

        void Fail(string text)
        {
            MessageBox.Show(this, text, T[0], MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        }

        protected override void OnFormClosed(FormClosedEventArgs e)
        {
            SystemEvents.UserPreferenceChanged -= OnTheme;
            // Chiudere lo stdin è il segnale di spegnimento: il server ferma il motore e salva l'addestramento in corso.
            try { server?.StandardInput.Close(); server?.WaitForExit(4000); } catch (InvalidOperationException) { /* già terminato */ }
            base.OnFormClosed(e);
        }
    }
}
