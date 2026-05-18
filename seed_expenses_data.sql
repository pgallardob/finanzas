-- Datos de prueba para Proveedores
INSERT INTO providers (rut, name, email, phone, active) VALUES
('76.123.456-7', 'Constructora Andes Spa', 'contacto@andes.cl', '+56912345678', true),
('76.234.567-8', 'Mantenciones Eléctricas Ltda', 'ventas@electricas.cl', '+56923456789', true),
('76.345.678-9', 'Servicios de Limpieza CleanCo', 'info@cleanco.cl', '+56934567890', true),
('76.456.789-0', 'Seguridad Patagónica', 'admin@patagonica.cl', '+56945678901', true),
('76.567.890-1', 'Jardinería Verde Natural', 'contacto@verdenatural.cl', '+56956789012', true),
('76.678.901-2', 'Servicios Informáticos TechCorp', 'soporte@techcorp.cl', '+56967890123', true),
('76.789.012-3', 'Materiales de Construcción BuildMax', 'ventas@buildmax.cl', '+56978901234', true),
('76.890.123-4', 'Consultoría Contable Finanzas Spa', 'info@finanzas.cl', '+56989012345', true);

-- Datos de prueba para Categorías de Egresos
INSERT INTO expense_categories (name) VALUES
('Mantenimiento General'),
('Reparaciones'),
('Servicios Básicos'),
('Seguridad'),
('Limpieza'),
('Jardinería'),
('Administración'),
('Seguros'),
('Impuestos'),
('Remuneraciones'),
('Insumos'),
('Equipamiento'),
('Consultorías'),
('Marketing'),
('Eventos');
