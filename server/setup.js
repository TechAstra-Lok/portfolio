'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const readline = require('readline');

const CONFIG_PATH = path.join(__dirname, 'config.json');

function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    return `scrypt$${salt}$${derived}`;
}

function ask(rl, question) {
    return new Promise((resolve) => rl.question(question, resolve));
}

function askHidden(promptText) {
    return new Promise((resolve) => {
        if (!process.stdin.isTTY) {
            const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
            rl.question(promptText, (ans) => { rl.close(); resolve(ans); });
            return;
        }
        process.stdout.write(promptText);
        let value = '';
        const onData = (charBuf) => {
            const ch = charBuf.toString('utf8');
            if (ch === '\r' || ch === '\n' || ch === '\u0004') {
                process.stdin.setRawMode(false);
                process.stdin.pause();
                process.stdin.removeListener('data', onData);
                process.stdout.write('\n');
                resolve(value);
            } else if (ch === '\u0003') {
                process.exit(1);
            } else if (ch === '\u007f' || ch === '\b') {
                value = value.slice(0, -1);
            } else {
                value += ch;
            }
        };
        process.stdin.setRawMode(true);
        process.stdin.resume();
        process.stdin.on('data', onData);
    });
}

async function main() {
    if (process.argv.includes('--print-hash')) {
        const pw = await askHidden('Enter password to hash (min 10 chars): ');
        if (pw.length < 10) {
            console.error('Error: Password must be at least 10 characters long.');
            process.exit(1);
        }
        console.log('ADMIN_PASSWORD_HASH=' + hashPassword(pw));
        return;
    }

    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const usernameInput = (await ask(rl, 'Admin username [admin]: ')).trim() || 'admin';
    rl.close();

    if (!/^[a-zA-Z0-9._-]{3,40}$/.test(usernameInput)) {
        console.error('Error: Username must be 3-40 characters (letters, numbers, ., _, -).');
        process.exit(1);
    }

    const password = await askHidden('Admin password (min 10 chars): ');
    if (password.length < 10) {
        console.error('Error: Password must be at least 10 characters long.');
        process.exit(1);
    }
    const confirm = await askHidden('Confirm password: ');
    if (password !== confirm) {
        console.error('Error: Passwords do not match.');
        process.exit(1);
    }

    const cfg = {
        adminUser: usernameInput,
        passwordHash: hashPassword(password),
        createdAt: new Date().toISOString()
    };

    const tmpPath = `${CONFIG_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(cfg, null, 2) + '\n', { mode: 0o600 });
    fs.renameSync(tmpPath, CONFIG_PATH);

    console.log('\nSaved hashed credentials to server/config.json (gitignored).');
    console.log('Start the backend with: node server/server.js');
}

main().catch((err) => {
    console.error('Setup failed:', err.message);
    process.exit(1);
});
