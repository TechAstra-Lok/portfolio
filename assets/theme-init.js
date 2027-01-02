(function () {
    'use strict';
    try {
        var savedTheme = localStorage.getItem('site_theme');
        if (savedTheme !== 'light' && savedTheme !== 'dark') {
            savedTheme = 'light';
        }
        document.documentElement.setAttribute('data-theme', savedTheme);
    } catch (_err) {
        document.documentElement.setAttribute('data-theme', 'light');
    }
})();
