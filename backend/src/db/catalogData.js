// Official product catalog for Carnicería Suprema (Res, Cerdo, Varios)
// Fields: [sku, name, main_group, category, unit, cost_price, sale_price, wholesale_price, wholesale_min_qty, stock, min_stock, supplierKey]

const CATALOG_PRODUCTS = [
  // --- CARNES: RES (10) ---
  ['RES-001', 'Bistec de Res', 'Carne', 'Res', 'kg', 145.00, 210.00, 190.00, 5, 28.0, 10.0, 'res'],
  ['RES-002', 'Chuleta de Res', 'Carne', 'Res', 'kg', 135.00, 195.00, 175.00, 5, 22.0, 10.0, 'res'],
  ['RES-003', 'Costilla con Hueso de Res', 'Carne', 'Res', 'kg', 130.00, 190.00, 170.00, 5, 25.0, 10.0, 'res'],
  ['RES-004', 'Hígado de Res', 'Carne', 'Res', 'kg', 55.00, 92.00, 80.00, 5, 14.0, 6.0, 'res'],
  ['RES-005', 'Costilla sin Hueso de Res', 'Carne', 'Res', 'kg', 155.00, 225.00, 205.00, 5, 18.0, 8.0, 'res'],
  ['RES-006', 'Suadero de Res', 'Carne', 'Res', 'kg', 138.00, 198.00, 180.00, 5, 20.0, 10.0, 'res'],
  ['RES-007', 'Chamberete de Res', 'Carne', 'Res', 'kg', 125.00, 185.00, 168.00, 5, 7.0, 10.0, 'res'],
  ['RES-008', 'Arrachera de Res', 'Carne', 'Res', 'kg', 195.00, 289.00, 260.00, 5, 30.0, 12.0, 'res'],
  ['RES-009', 'Molida de Res', 'Carne', 'Res', 'kg', 128.00, 189.00, 170.00, 5, 26.0, 12.0, 'res'],
  ['RES-010', 'Filete de Res', 'Carne', 'Res', 'kg', 260.00, 380.00, 345.00, 5, 6.0, 8.0, 'res'],

  // --- CARNES: CERDO (12) ---
  ['CER-001', 'Pata de Cerdo', 'Carne', 'Cerdo', 'kg', 48.00, 82.00, 72.00, 5, 16.0, 6.0, 'cerdo'],
  ['CER-002', 'Maciza de Cerdo', 'Carne', 'Cerdo', 'kg', 88.00, 135.00, 120.00, 5, 32.0, 12.0, 'cerdo'],
  ['CER-003', 'Costilla de Cerdo', 'Carne', 'Cerdo', 'kg', 96.00, 148.00, 132.00, 5, 24.0, 10.0, 'cerdo'],
  ['CER-004', 'Tocineta de Cerdo', 'Carne', 'Cerdo', 'kg', 115.00, 175.00, 158.00, 5, 15.0, 8.0, 'cerdo'],
  ['CER-005', 'Arrachera Texana de Cerdo', 'Carne', 'Cerdo', 'kg', 118.00, 179.00, 160.00, 5, 18.0, 8.0, 'cerdo'],
  ['CER-006', 'Molida de Cerdo', 'Carne', 'Cerdo', 'kg', 84.00, 128.00, 115.00, 5, 22.0, 10.0, 'cerdo'],
  ['CER-007', 'Ahumada de Cerdo', 'Carne', 'Cerdo', 'kg', 105.00, 158.00, 142.00, 5, 5.0, 10.0, 'cerdo'],
  ['CER-008', 'Chicharrón', 'Carne', 'Cerdo', 'kg', 130.00, 195.00, 175.00, 5, 14.0, 6.0, 'cerdo'],
  ['CER-009', 'Chicharrón Prensado', 'Carne', 'Cerdo', 'kg', 125.00, 188.00, 170.00, 5, 12.0, 6.0, 'cerdo'],
  ['CER-010', 'Chorizo', 'Carne', 'Cerdo', 'kg', 90.00, 142.00, 125.00, 5, 20.0, 8.0, 'cerdo'],
  ['CER-011', 'Carne al Pastor', 'Carne', 'Cerdo', 'kg', 102.00, 155.00, 138.00, 5, 25.0, 10.0, 'cerdo'],
  ['CER-012', 'Chorizo con Tripa', 'Carne', 'Cerdo', 'kg', 98.00, 152.00, 135.00, 5, 15.0, 8.0, 'cerdo'],

  // --- VARIOS / PRODUCTOS EXTRAS (5) ---
  ['VAR-001', 'Queso', 'Productos Extras', 'Varios', 'kg', 110.00, 165.00, 148.00, 5, 15.0, 6.0, 'varios'],
  ['VAR-002', 'Sazonador', 'Productos Extras', 'Varios', 'pza', 35.00, 65.00, 55.00, 6, 24.0, 8.0, 'varios'],
  ['VAR-003', 'Carbón', 'Productos Extras', 'Varios', 'bolsa', 55.00, 92.00, 80.00, 5, 35.0, 12.0, 'varios'],
  ['VAR-004', 'Chistorra', 'Productos Extras', 'Varios', 'kg', 125.00, 189.00, 170.00, 5, 4.0, 8.0, 'varios'],
  ['VAR-005', 'Chorizo Argentino', 'Productos Extras', 'Varios', 'kg', 120.00, 185.00, 165.00, 5, 14.0, 6.0, 'varios'],
];

module.exports = { CATALOG_PRODUCTS };
