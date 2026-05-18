# error-handling.md

Error Handling Strategy — Sistema Finanzas Condominio

# Tipos Error

ValidationError
DomainError
NotFoundError
UnauthorizedError
ForbiddenError
ConflictError

---

# Response Error

{
success:false,
error:"message",
code:"ERROR_CODE"
}

---

# ValidationError

400

Ejemplos

invalid rut
missing period
invalid amount

---

# DomainError

422

Ejemplos

payment exceeds debt
tenant already active
period closed

---

# NotFoundError

404

property not found
charge not found

---

# UnauthorizedError

401

invalid token

---

# ForbiddenError

403

role not allowed

---

# ConflictError

409

duplicate period
duplicate property

---

# Global Filter

NestJS

HttpExceptionFilter

---

# Formato Error Final

{
success:false,
code:"DOMAIN_ERROR",
message:"payment exceeds debt"
}
