# pagination-filtering.md

Pagination & Filtering — Sistema Finanzas Condominio

# Pagination

Query

?page=1
?limit=10

---

# Response

{
data:[],
meta:{
page:1,
limit:10,
total:100
}
}

---

# Sorting

?sort=period
?order=asc

---

# Filters Charges

?propertyId=
?status=
?period=

---

# Filters Payments

?from=
?to=
?method=

---

# Filters Expenses

?categoryId=
?status=
?providerRut=

---

# Filters Properties

?condominiumId=
?tower=
?ownerRut=

---

# Default

page=1
limit=20

---

# Max Limit

limit=100

---

# Implementation

PaginationDto

page
limit
sort
order

---

# DB Query

limit offset

---

# Example

GET /charges?page=1&limit=20&status=pending
