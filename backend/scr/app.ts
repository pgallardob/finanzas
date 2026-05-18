import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import { supabase } from "./config/supabase.js";
import ownerRoutes from "./routes/owners.js";
import propertyRoutes from "./routes/properties.js";
import tenantRoutes from "./routes/tenants.js";
import chargeRoutes from "./routes/charges.js";
import paymentRoutes from "./routes/payments.js";
import expenseRoutes from "./routes/expenses.js";
import providerRoutes from "./routes/providers.js";
import employeeRoutes from "./routes/employees.js";
import payslipRoutes from "./routes/payslips.js";
import dashboardRoutes from "./routes/dashboard.js";
import arrearsRoutes from "./routes/arrears.js";
import expenseCategoryRoutes from "./routes/expenseCategories.js";
import employeeDocumentRoutes from "./routes/employeeDocuments.js";
import uploadRoutes from "./routes/upload.js";

// Cargar variables de entorno
dotenv.config();

// 1️⃣ Crear la app
const app = express();

// 2️⃣ Middlewares básicos
app.use(cors());
app.use(express.json());

// LOGGING - Ver todas las peticiones
app.use((req, res, next) => {
  console.log(`➡️  ${req.method} ${req.path}`);
  next();
});

// 3️⃣ Rutas API - PRIMERO (antes de archivos estáticos)

// Ruta principal API
app.get("/api", (req, res) => {
  console.log('✅ GET /api llamado');
  res.json({ success: true, message: "API Finanzas Condominio funcionando" });
});

// Ruta de diagnóstico - SIEMPRE debe funcionar
app.get("/ping", (req, res) => {
  console.log('✅ GET /ping llamado');
  res.json({ success: true, message: "pong" });
});

// Ruta de prueba a la base de datos
app.get("/api/test-db", async (req, res) => {
  try {
    const { data, error } = await supabase.from("owners").select("*");
    if (error) throw error;
    res.json({ success: true, data });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, error: "Error al consultar la base de datos" });
  }
});

// 🔹 Conectar rutas modulares
app.use("/api/owners", ownerRoutes);
app.use("/api/properties", propertyRoutes);
app.use("/api/tenants", tenantRoutes);
app.use("/api/charges", chargeRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/expenses", expenseRoutes);
app.use("/api/providers", providerRoutes);
app.use("/api/employees", employeeRoutes);
app.use("/api/payslips", payslipRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/arrears", arrearsRoutes);
app.use("/api/expense-categories", expenseCategoryRoutes);
app.use("/api/employees", employeeDocumentRoutes);
app.use("/api/upload", uploadRoutes);

// 4️⃣ Archivos estáticos - DESPUÉS de las rutas API
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendPath = path.join(__dirname, "../../frontend");

// Servir archivos estáticos directamente
app.use(express.static(frontendPath));

// 5️⃣ 404 para rutas no encontradas (solo API devuelve JSON)
app.use((req, res) => {
  if (req.path.startsWith('/api')) {
    return res.status(404).json({ success: false, error: 'Ruta API no encontrada: ' + req.originalUrl });
  }
  // Para rutas no-API, devolver el index.html (SPA behavior)
  res.sendFile(path.join(frontendPath, 'index.html'));
});

// 6️⃣ Manejo de errores global
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error('Error del servidor:', err);
  res.status(500).json({ success: false, error: err.message || 'Error interno del servidor' });
});

// 7️⃣ Inicializar servidor
const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`✅ Backend corriendo en http://localhost:${PORT}`);
  console.log(`📡 API Endpoints:`);
  console.log(`   - GET    http://localhost:${PORT}/api/owners`);
  console.log(`   - POST   http://localhost:${PORT}/api/owners`);
  console.log(`   - GET    http://localhost:${PORT}/api/tenants`);
  console.log(`   - POST   http://localhost:${PORT}/api/tenants`);
  console.log(`   - GET    http://localhost:${PORT}/api/charges`);
  console.log(`   - POST   http://localhost:${PORT}/api/charges`);
  console.log(`   - GET    http://localhost:${PORT}/api/payments`);
  console.log(`   - POST   http://localhost:${PORT}/api/payments`);
  console.log(`   - GET    http://localhost:${PORT}/api/arrears`);
  console.log(`   - GET    http://localhost:${PORT}/api/arrears/stats`);
  console.log(`🌐 El frontend corre separado en http://localhost:3000`);
});