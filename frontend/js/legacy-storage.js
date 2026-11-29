// Remove only keys from the retired localStorage-based login, not preferences
// or the current HttpOnly session cookie. No stored values are read or logged.
try {
    for (const storage of [localStorage, sessionStorage]) {
        storage.removeItem('token'); storage.removeItem('user');
    }
} catch { /* Storage may be disabled by the browser; login still works. */ }
