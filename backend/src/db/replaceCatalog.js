const pool = require('./pool');
const { CATALOG_PRODUCTS } = require('./catalogData');

async function replaceCatalog() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Look up existing suppliers to link each group nicely
    const supRes = await client.query('SELECT id, name, category FROM suppliers WHERE active = TRUE ORDER BY id ASC');
    const suppliers = supRes.rows;
    const findSup = (regex) => suppliers.find((s) => regex.test(`${s.name} ${s.category}`))?.id || suppliers[0]?.id || null;

    const supMap = {
      res: findSup(/res|ganadera/i),
      cerdo: findSup(/cerdo|porcicola|porcícola/i),
      varios: findSup(/extra|asador|varios/i),
    };

    // Delete old demo products (sale_items.product_id & supplier_purchase_items.product_id are ON DELETE SET NULL, so sales history is preserved!)
    await client.query('DELETE FROM offers');
    await client.query('DELETE FROM products');

    const inserted = {};
    for (const [
      sku,
      name,
      main_group,
      category,
      unit,
      cost_price,
      sale_price,
      wholesale_price,
      wholesale_min_qty,
      stock,
      min_stock,
      supKey,
    ] of CATALOG_PRODUCTS) {
      const r = await client.query(
        `INSERT INTO products
           (sku, name, main_group, category, unit, cost_price, sale_price, wholesale_price, wholesale_min_qty, stock, min_stock, supplier_id, active)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,TRUE)
         RETURNING id, sku, name`,
        [
          sku,
          name,
          main_group,
          category,
          unit,
          cost_price,
          sale_price,
          wholesale_price,
          wholesale_min_qty,
          stock,
          min_stock,
          supMap[supKey] || null,
        ]
      );
      inserted[sku] = r.rows[0];
    }

    // Seed clean active offers matching the new catalog
    if (inserted['RES-008']) {
      await client.query(
        `INSERT INTO offers (name, description, offer_type, discount_value, scope, product_id, min_quantity, start_date, end_date, active)
         VALUES ('Especial Parrillero Arrachera', 'Precio especial en Arrachera de Res', 'fixed_price', 265.00, 'product', $1, 1, CURRENT_DATE - 1, CURRENT_DATE + 30, TRUE)`,
        [inserted['RES-008'].id]
      );
    }
    if (inserted['CER-011']) {
      await client.query(
        `INSERT INTO offers (name, description, offer_type, discount_value, scope, product_id, min_quantity, start_date, end_date, active)
         VALUES ('Promo Carne al Pastor 10%', '10% de descuento en Carne al Pastor', 'percentage', 10.00, 'product', $1, 1, CURRENT_DATE - 1, CURRENT_DATE + 20, TRUE)`,
        [inserted['CER-011'].id]
      );
    }
    if (inserted['VAR-003']) {
      await client.query(
        `INSERT INTO offers (name, description, offer_type, discount_value, scope, product_id, min_quantity, start_date, end_date, active)
         VALUES ('Descuento Carbón 2+ Bolsas', '$12 menos por bolsa al llevar 2 o más', 'fixed_discount', 12.00, 'product', $1, 2, CURRENT_DATE, CURRENT_DATE + 30, TRUE)`,
        [inserted['VAR-003'].id]
      );
    }

    await client.query('COMMIT');
    console.log(`Catalog replaced successfully! Total products inserted: ${Object.keys(inserted).length}`);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

replaceCatalog()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Failed to replace catalog:', err);
    process.exit(1);
  });
