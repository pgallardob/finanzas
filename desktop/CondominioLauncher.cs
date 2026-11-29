using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Text;
using System.Windows.Forms;

[assembly: AssemblyTitle("Administrador Condominio")]
[assembly: AssemblyDescription("Acceso de escritorio a la instalación web de Condominio")]
[assembly: AssemblyProduct("Administrador Condominio")]
[assembly: AssemblyVersion("1.0.0.0")]

namespace CondominioDesktop
{
    internal static class Program
    {
        internal static readonly string SettingsFile = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "CondominioLauncher", "app-url.txt");

        [STAThread]
        private static int Main(string[] args)
        {
            if (args.Length == 1 && args[0] == "--self-test") return SelfTest();
            if (args.Length > 0 && !(args.Length == 1 && args[0] == "--configure")) return 2;
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            try
            {
                string address = ReadAddress();
                if (args.Length == 0 && address != null) { OpenApplication(address); return 0; }
                using (ConfigurationWindow window = new ConfigurationWindow(address)) Application.Run(window);
                return 0;
            }
            catch
            {
                MessageBox.Show("No se pudo abrir la aplicación. Vuelva a configurar su dirección con el argumento --configure.",
                    "Administrador Condominio", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return 1;
            }
        }

        internal static string NormalizeAddress(string value)
        {
            if (String.IsNullOrWhiteSpace(value) || value.Length > 2048) return null;
            foreach (char character in value) if (Char.IsControl(character)) return null;
            Uri address;
            if (!Uri.TryCreate(value.Trim(), UriKind.Absolute, out address) || address.Scheme != Uri.UriSchemeHttps
                || address.HostNameType != UriHostNameType.Dns || address.UserInfo.Length != 0
                || address.AbsolutePath != "/" || address.Query.Length != 0 || address.Fragment.Length != 0) return null;
            string host = address.DnsSafeHost.ToLowerInvariant();
            if (host == "localhost" || host.EndsWith(".localhost") || host.EndsWith(".invalid")
                || host.EndsWith(".example") || host.IndexOf('.') < 0) return null;
            return address.GetLeftPart(UriPartial.Authority) + "/";
        }

        private static string ReadAddress()
        {
            try
            {
                if (!File.Exists(SettingsFile) || new FileInfo(SettingsFile).Length > 4096) return null;
                return NormalizeAddress(File.ReadAllText(SettingsFile, Encoding.UTF8));
            }
            catch (IOException) { return null; }
            catch (UnauthorizedAccessException) { return null; }
        }

        internal static void SaveAddress(string address)
        {
            string normalized = NormalizeAddress(address);
            if (normalized == null) throw new ArgumentException("Invalid application origin");
            string directory = Path.GetDirectoryName(SettingsFile);
            Directory.CreateDirectory(directory);
            string temporary = Path.Combine(directory, "app-url-" + Guid.NewGuid().ToString("N") + ".tmp");
            try
            {
                using (FileStream stream = new FileStream(temporary, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                using (StreamWriter writer = new StreamWriter(stream, new UTF8Encoding(false))) writer.Write(normalized);
                if (File.Exists(SettingsFile)) File.Replace(temporary, SettingsFile, null);
                else File.Move(temporary, SettingsFile);
            }
            finally { if (File.Exists(temporary)) File.Delete(temporary); }
        }

        internal static void OpenApplication(string address)
        {
            string normalized = NormalizeAddress(address);
            if (normalized == null) throw new ArgumentException("Invalid application origin");
            foreach (string folder in new string[] {
                Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
                Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData) })
            {
                if (String.IsNullOrEmpty(folder)) continue;
                string chrome = Path.Combine(folder, "Google", "Chrome", "Application", "chrome.exe");
                if (!File.Exists(chrome)) continue;
                Process.Start(new ProcessStartInfo(chrome, "--app=\"" + normalized + "\"") { UseShellExecute = false });
                return;
            }
            Process.Start(new ProcessStartInfo(normalized) { UseShellExecute = true });
        }

        private static int SelfTest()
        {
            string[,] cases = {
                { "https://condominio-fixture.onrender.com", "https://condominio-fixture.onrender.com/" },
                { "https://residentes.fixture.cl/", "https://residentes.fixture.cl/" },
                { "", null }, { "http://fixture.cl", null }, { "javascript:alert(1)", null },
                { "file:///C:/Windows/notepad.exe", null }, { "https://user:PRIVATE_SENTINEL@fixture.cl", null },
                { "https://fixture.cl/login.html", null }, { "https://fixture.cl/?token=PRIVATE_SENTINEL", null },
                { "https://fixture.cl/#PRIVATE_SENTINEL", null }, { "https://localhost", null },
                { "https://127.0.0.1", null }, { "https://fixture.invalid", null },
                { "https://fixture.cl\r\n--new-window", null }
            };
            for (int index = 0; index < cases.GetLength(0); index++)
                if (NormalizeAddress(cases[index, 0]) != cases[index, 1]) return 1;
            using (Icon icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath))
                if (icon == null || icon.Width < 32) return 1;
            Console.WriteLine("15/15 launcher checks passed; no browser, server or user settings were opened.");
            return 0;
        }
    }

    internal sealed class ConfigurationWindow : Form
    {
        private readonly TextBox address;
        private readonly Label status;

        internal ConfigurationWindow(string current)
        {
            Text = "Administrador Condominio";
            Name = "CondominioLauncherConfiguration";
            ClientSize = new Size(620, 310);
            Font = new Font("Segoe UI", 10F);
            AutoScaleMode = AutoScaleMode.Font;
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            BackColor = Color.FromArgb(248, 250, 252);

            Label title = new Label { Text = "Acceso a Condominio", Left = 24, Top = 20, Width = 570, Height = 30,
                Font = new Font("Segoe UI", 15F, FontStyle.Bold), ForeColor = Color.FromArgb(30, 58, 95) };
            Label description = new Label { Text = "Abre su instalación web en Chrome. No inicia un servidor en este computador.",
                Left = 24, Top = 62, Width = 570, Height = 46 };
            Label label = new Label { Text = "Dirección HTTPS de su instalación", Left = 24, Top = 112, Width = 570, Height = 24 };
            address = new TextBox { Name = "ApplicationUrl", AccessibleName = "Dirección HTTPS de su instalación",
                Left = 24, Top = 141, Width = 570, MaxLength = 2048, Text = current ?? "" };
            status = new Label { Name = "ConfigurationStatus", AccessibleName = "Estado de configuración", Left = 24,
                Top = 181, Width = 570, Height = 57, ForeColor = Color.FromArgb(71, 85, 105),
                Text = current == null ? "Todavía no hay una dirección configurada. Cuando Condominio esté publicado en Render, ingrese aquí su URL real."
                    : "Se guarda únicamente esta dirección pública. Las contraseñas se ingresan en la aplicación web, no en este lanzador." };
            Button save = new Button { Name = "SaveAndOpen", Text = "Guardar y abrir", Left = 365, Top = 254, Width = 142, Height = 34 };
            Button cancel = new Button { Text = "Salir", Left = 519, Top = 254, Width = 75, Height = 34, DialogResult = DialogResult.Cancel };
            save.Click += SaveAndOpen;
            Controls.AddRange(new Control[] { title, description, label, address, status, save, cancel });
            AcceptButton = save;
            CancelButton = cancel;
        }

        private void SaveAndOpen(object sender, EventArgs args)
        {
            string normalized = Program.NormalizeAddress(address.Text);
            if (normalized == null)
            {
                status.ForeColor = Color.FromArgb(185, 28, 28);
                status.Text = "Ingrese solo la dirección HTTPS principal, sin usuario, contraseña, rutas, parámetros ni códigos de acceso.";
                address.Focus();
                return;
            }
            try { Program.SaveAddress(normalized); Program.OpenApplication(normalized); Close(); }
            catch
            {
                status.ForeColor = Color.FromArgb(185, 28, 28);
                status.Text = "No se pudo guardar o abrir la dirección. Revise los permisos de su sesión y la instalación del navegador; no desactive las protecciones de Windows.";
            }
        }
    }
}
