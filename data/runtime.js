(function (global) {
    'use strict';
    // Default static runtime config (GitHub Pages / offline).
    // When running server/server.js, this endpoint is served dynamically with backendMode: true.
    global.PORTFOLIO_RUNTIME = {
        backendMode: false,
        apiBaseUrl: ''
    };
})(window);
