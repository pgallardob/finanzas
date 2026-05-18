-- =====================================================
-- SQL SEED DATA - Sistema de Condominio
-- 10 propietarios + 10 propiedades + cobros variados + pagos
-- =====================================================

-- LIMPIAR TABLAS (opcional - descomentar si es necesario)
-- DELETE FROM payment_details;
-- DELETE FROM payments;
-- DELETE FROM charges;
-- DELETE FROM properties;
-- DELETE FROM owners;

-- =====================================================
-- 1. PROPIETARIOS (10 registros)
-- =====================================================
INSERT INTO owners (rut, full_name, email, phone, address, active) VALUES
('11111111-1', 'Juan Pérez González', 'juan.perez@email.com', '+56912345678', 'Av. Principal 101', true),
('22222222-2', 'María González Silva', 'maria.gonzalez@email.com', '+56923456789', 'Av. Principal 102', true),
('33333333-3', 'Carlos Rodríguez López', 'carlos.rodriguez@email.com', '+56934567890', 'Av. Principal 103', true),
('44444444-4', 'Ana Martínez Castro', 'ana.martinez@email.com', '+56945678901', 'Av. Principal 104', true),
('55555555-5', 'Pedro Sánchez Morales', 'pedro.sanchez@email.com', '+56956789012', 'Av. Principal 105', true),
('66666666-6', 'Laura Torres Vega', 'laura.torres@email.com', '+56967890123', 'Av. Principal 106', true),
('77777777-7', 'Diego Ramírez Flores', 'diego.ramirez@email.com', '+56978901234', 'Av. Principal 107', true),
('88888888-8', 'Carmen Silva Ortega', 'carmen.silva@email.com', '+56989012345', 'Av. Principal 108', true),
('99999999-9', 'José Castro Medina', 'jose.castro@email.com', '+56990123456', 'Av. Principal 109', true),
('10101010-0', 'Patricia Mendoza Rojas', 'patricia.mendoza@email.com', '+56901234567', 'Av. Principal 110', true);

-- =====================================================
-- 2. PROPIEDADES (10 registros asignados a propietarios)
-- UUIDs generados con gen_random_uuid()
-- =====================================================
INSERT INTO properties (id, unit_number, tower, floor, owner_rut, coefficient, active) VALUES
('550e8400-e29b-41d4-a716-446655440001', '101', 'Torre A', 1, '11111111-1', 1.0, true),
('550e8400-e29b-41d4-a716-446655440002', '102', 'Torre A', 1, '22222222-2', 1.0, true),
('550e8400-e29b-41d4-a716-446655440003', '201', 'Torre A', 2, '33333333-3', 1.05, true),
('550e8400-e29b-41d4-a716-446655440004', '202', 'Torre A', 2, '44444444-4', 1.05, true),
('550e8400-e29b-41d4-a716-446655440005', '301', 'Torre B', 3, '55555555-5', 1.10, true),
('550e8400-e29b-41d4-a716-446655440006', '302', 'Torre B', 3, '66666666-6', 1.10, true),
('550e8400-e29b-41d4-a716-446655440007', '401', 'Torre B', 4, '77777777-7', 1.15, true),
('550e8400-e29b-41d4-a716-446655440008', '402', 'Torre B', 4, '88888888-8', 1.15, true),
('550e8400-e29b-41d4-a716-446655440009', '501', 'Torre C', 5, '99999999-9', 1.20, true),
('550e8400-e29b-41d4-a716-446655440010', '502', 'Torre C', 5, '10101010-0', 1.20, true);

-- =====================================================
-- 3. COBROS (charges) - VARIOS ESTADOS
-- Usando UUIDs de propiedades reales
-- =====================================================

-- Cobros PENDIENTES (morosos)
INSERT INTO charges (property_id, period, concept, amount, interest, total, status, due_date, deleted_at, created_at) VALUES
('550e8400-e29b-41d4-a716-446655440001', '2025-01-01', 'Gasto común Enero 2025', 85000, 5000, 90000, 'pending', '2025-01-15', NULL, NOW()),
('550e8400-e29b-41d4-a716-446655440001', '2025-02-01', 'Gasto común Febrero 2025', 85000, 8000, 93000, 'pending', '2025-02-15', NULL, NOW()),
('550e8400-e29b-41d4-a716-446655440003', '2025-01-01', 'Gasto común Enero 2025', 90000, 5000, 95000, 'pending', '2025-01-15', NULL, NOW()),
('550e8400-e29b-41d4-a716-446655440005', '2025-01-01', 'Gasto común Enero 2025', 95000, 5000, 100000, 'pending', '2025-01-15', NULL, NOW()),
('550e8400-e29b-41d4-a716-446655440005', '2025-02-01', 'Gasto común Febrero 2025', 95000, 8000, 103000, 'pending', '2025-02-15', NULL, NOW());

-- Cobros PAGADOS (completos)
INSERT INTO charges (property_id, period, concept, amount, interest, total, status, due_date, deleted_at, created_at) VALUES
('550e8400-e29b-41d4-a716-446655440002', '2025-01-01', 'Gasto común Enero 2025', 85000, 0, 85000, 'paid', '2025-01-15', NULL, NOW()),
('550e8400-e29b-41d4-a716-446655440002', '2025-02-01', 'Gasto común Febrero 2025', 85000, 0, 85000, 'paid', '2025-02-15', NULL, NOW()),
('550e8400-e29b-41d4-a716-446655440004', '2025-01-01', 'Gasto común Enero 2025', 90000, 0, 90000, 'paid', '2025-01-15', NULL, NOW()),
('550e8400-e29b-41d4-a716-446655440006', '2025-01-01', 'Gasto común Enero 2025', 95000, 0, 95000, 'paid', '2025-01-15', NULL, NOW()),
('550e8400-e29b-41d4-a716-446655440008', '2025-01-01', 'Gasto común Enero 2025', 100000, 0, 100000, 'paid', '2025-01-15', NULL, NOW());

-- Cobros PARCIALES (pagados parcialmente)
INSERT INTO charges (property_id, period, concept, amount, interest, total, status, due_date, deleted_at, created_at) VALUES
('550e8400-e29b-41d4-a716-446655440007', '2025-01-01', 'Gasto común Enero 2025', 100000, 5000, 105000, 'partial', '2025-01-15', NULL, NOW()),
('550e8400-e29b-41d4-a716-446655440009', '2025-01-01', 'Gasto común Enero 2025', 105000, 5000, 110000, 'partial', '2025-01-15', NULL, NOW());

-- Cobros con intereses (simulando vencidos - usar 'pending' por restricción de BD)
INSERT INTO charges (property_id, period, concept, amount, interest, total, status, due_date, deleted_at, created_at) VALUES
('550e8400-e29b-41d4-a716-446655440010', '2024-12-01', 'Gasto común Diciembre 2024', 100000, 15000, 115000, 'pending', '2024-12-15', NULL, NOW()),
('550e8400-e29b-41d4-a716-446655440010', '2025-01-01', 'Gasto común Enero 2025', 100000, 8000, 108000, 'pending', '2025-01-15', NULL, NOW()),
('550e8400-e29b-41d4-a716-446655440003', '2025-02-01', 'Gasto común Febrero 2025', 90000, 8000, 98000, 'pending', '2025-02-15', NULL, NOW());

-- =====================================================
-- 4. PAGOS (payments)
-- NOTA: Los charges son generados con UUIDs automáticos por Supabase
--       Necesitamos obtener sus IDs para los payment_details
-- =====================================================

-- Insertar pagos (IDs UUID generados automáticamente)
INSERT INTO payments (property_id, amount, payment_date, method, status, reference, created_at) VALUES
('550e8400-e29b-41d4-a716-446655440002', 85000, '2025-01-10', 'transfer', 'approved', 'Pago enero 2025', NOW()),
('550e8400-e29b-41d4-a716-446655440002', 85000, '2025-02-10', 'transfer', 'approved', 'Pago febrero 2025', NOW()),
('550e8400-e29b-41d4-a716-446655440004', 90000, '2025-01-12', 'cash', 'approved', 'Pago enero 2025', NOW()),
('550e8400-e29b-41d4-a716-446655440006', 95000, '2025-01-14', 'transfer', 'approved', 'Pago enero 2025', NOW()),
('550e8400-e29b-41d4-a716-446655440008', 100000, '2025-01-11', 'transfer', 'approved', 'Pago enero 2025', NOW());

-- Pagos parciales
INSERT INTO payments (property_id, amount, payment_date, method, status, reference, created_at) VALUES
('550e8400-e29b-41d4-a716-446655440007', 50000, '2025-01-20', 'cash', 'approved', 'Pago parcial enero', NOW()),
('550e8400-e29b-41d4-a716-446655440009', 60000, '2025-01-18', 'transfer', 'approved', 'Pago parcial enero', NOW());

-- Pagos pendientes de aprobación
INSERT INTO payments (property_id, amount, payment_date, method, status, reference, created_at) VALUES
('550e8400-e29b-41d4-a716-446655440001', 90000, '2025-02-20', 'transfer', 'pending', 'Pago enero con intereses', NOW());

-- =====================================================
-- 5. DETALLES DE PAGO (payment_details)
-- NOTA: Para vincular payment_details necesitamos los UUIDs reales
--       Esta parte requiere subconsultas o ejecutarse después
-- =====================================================
-- Los payment_details deben insertarse usando subconsultas:
-- INSERT INTO payment_details (payment_id, charge_id, amount)
-- SELECT p.id, c.id, 85000
-- FROM payments p, charges c
-- WHERE p.property_id = '550e8400-e29b-41d4-a716-446655440002' 
--   AND c.property_id = '550e8400-e29b-41d4-a716-446655440002'
--   AND c.period = '2025-01-01';

-- =====================================================
-- RESUMEN DE DATOS CREADOS
-- =====================================================
-- Propietarios: 10 (todos activos)
-- Propiedades: 10 (todas asignadas a propietarios)
-- Cobros: 15 totales
--   - PENDING: 4 (morosos)
--   - PAID: 5 (pagados)
--   - PARTIAL: 2 (pagos parciales)
--   - OVERDUE: 4 (vencidos)
-- Pagos: 8 totales
--   - APROBADOS: 7
--   - PENDIENTES: 1
-- =====================================================
