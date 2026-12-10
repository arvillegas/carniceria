# Carnicería Suprema — Sistema Integral Web para Carnicería

Sistema web responsivo y dinámico desarrollado con **React + Vite + Tailwind CSS**, **Node.js + Express** y **PostgreSQL**.

## Módulos Incluidos

- **Seguridad y Login**: Autenticación JWT con contraseñas encriptadas (`bcryptjs`), control de acceso por roles (`admin`, `cajero`, `almacen`), administración de usuarios y cambio de contraseña.
- **Dashboard Dinámico**: KPIs financieros, ventas por producto (cantidad y dinero), comparativas rápidas (Hoy, Semana, Mes) y filtro por **día**, **semana**, **mes** o **rango de fechas personalizado**, gráficas interactivas (Recharts) y panel de alertas de bajo stock.
- **Punto de Venta (POS)**: Selección de **cliente opcional** (por defecto *Público General*), categorías rápidas (**Carne** y **Productos Extras**), soporte para decimales (ej. `0.5 kg`, `1.25 kg`), cálculo de cambio, ticket imprimible, historial y cancelación con devolución automática de stock. **Descuenta inventario en tiempo real.**
- **Catálogo de Productos e Inventario**: CRUD completo, movimientos de inventario (`entrada`, `salida`, `merma`, `ajuste`, `devolución`) y **Alertas de Falta de Productos** (`stock <= min_stock`) visibles en la campana superior, menú lateral y Dashboard.
- **Catálogo de Clientes**: Gestión de clientes minoristas, mayoristas y restaurantes con historial de compras.
- **Reportes de Productos Más Vendidos y Proyecciones de Ventas**: Ranking filtrable por fecha y grupo con exportación a CSV; modelo de proyección estadística (regresión lineal + estacionalidad por día de la semana) a 7, 14 o 30 días y sugerencia de compra por producto.
- **Empleados y Nóminas**: Directorio de personal y cálculo/pago de nóminas (base, bonos, horas extra, deducciones) integrado automáticamente con Gastos y Pagos.
- **Control de Gastos**: Registro de gastos operativos por categoría y fecha.
- **Proveedores y Compras**: Gestión de proveedores y registro de compras que incrementan stock automáticamente y controlan cuentas por pagar.
- **Pagos**: Cuentas por pagar a proveedores con abonos/liquidaciones e historial consolidado de todos los egresos (proveedores, nómina, gastos y otros).

## Configuración y Ejecución

### 1. Base de Datos PostgreSQL
Copia `backend/.env.example` a `backend/.env` y configura tu conexión local de PostgreSQL:
```env
DATABASE_URL=postgresql://postgres:TU_PASSWORD@localhost:5433/carniceria_db
PG_ADMIN_URL=postgresql://postgres:TU_PASSWORD@localhost:5433/postgres
```
Para inicializar o re-verificar tablas y datos de prueba:
```bash
cd backend
npm run db:init
```

### 2. Iniciar Backend (Puerto 4100)
```bash
cd backend
npm run dev
```

### 3. Iniciar Frontend (Puerto 5180)
```bash
cd frontend
npm run dev
```
Abre `http://localhost:5180` en tu navegador.

## Credenciales de Acceso Iniciales

| Rol | Usuario | Contraseña |
| --- | --- | --- |
| Administrador | `admin` | `admin123` |
| Cajero / Ventas | `cajero` | `cajero123` |
| Almacén | `almacen` | `almacen123` |
