# financial-algorithms.md

Sistema Finanzas Condominio — Financial Algorithms

# 1 GENERACIÓN COBROS MENSUALES

Objetivo

crear cobros para todas las propiedades

Algoritmo

```txt id="fa1"
para cada propiedad
 calcular monto base
 crear charge
 guardar
```

Reglas

un cobro por propiedad por periodo
no duplicar periodo
status pending

---

# 2 CÁLCULO MORA AUTOMÁTICA

Condición

today > due_date
status != paid

Algoritmo

```txt id="fa2"
days = today - due_date
interest = amount * tasa * days
total = amount + interest
status overdue
```

Tasa

0.0005 diaria

---

# 3 PAGO PARCIAL

Entrada

payment amount
charges[]

Algoritmo

```txt id="fa3"
para cada charge
 aplicar pago
 reducir deuda
 si total <=0
  status paid
 sino
  status partial
```

---

# 4 DISTRIBUCIÓN PAGO MULTIPLE

Orden

más antiguo primero

Algoritmo

```txt id="fa4"
ordenar charges por period asc
for charge
 aplicar pago
 hasta amount=0
```

---

# 5 CAMBIO ARRENDATARIO

Algoritmo

```txt id="fa5"
buscar tenant activo
cerrar end_date
insert nuevo tenant
active true
```

Regla

solo uno activo

---

# 6 CIERRE MENSUAL

Objetivo

snapshot financiero

Algoritmo

```txt id="fa6"
income = sum(payments)
expenses = sum(expenses)
debt = sum(charges pendientes)

guardar snapshot
```

---

# 7 CÁLCULO DEUDA PROPIEDAD

Algoritmo

```txt id="fa7"
sum charges
status pending
partial
overdue
```

---

# 8 CÁLCULO MOROSIDAD

Algoritmo

```txt id="fa8"
overdue / total charges
```

---

# 9 REGENERAR INTERESES

Algoritmo

```txt id="fa9"
buscar overdue
recalcular interest
update total
```

---

# 10 ELIMINAR PAGO (REVERSO)

Algoritmo

```txt id="fa10"
revertir payment_details
recalcular charges
update status
```

---

# 11 RECARGO FIJO OPCIONAL

Algoritmo

```txt id="fa11"
si overdue
 total += late_fee
```

---

# 12 GENERAR PRORRATEO

Algoritmo

```txt id="fa12"
total gasto / suma coeficientes
charge = coef * valor
```

---

# 13 VALIDACIONES

no pagar charge cerrado
no pagar negativo
no duplicar periodo
tenant único activo

---

# Estados

charges

pending
partial
paid
overdue

payments

pending
approved
rejected
