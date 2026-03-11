module.exports = {
    apps: [
        {
            name: 'soma-backend',
            cwd: '/opt/soma/backend',
            script: 'dist/src/main.js',
            instances: 1,
            exec_mode: 'fork',
            env: {
                NODE_ENV: 'production',
                PORT: 3001
            },
            watch: false,
            max_memory_restart: '500M'
        },
        {
            name: 'soma-frontend',
            cwd: '/opt/soma/frontend',
            script: 'node_modules/next/dist/bin/next',
            args: 'start -p 3000',
            instances: 1,
            exec_mode: 'fork',
            env: {
                NODE_ENV: 'production',
                PORT: 3000
            },
            watch: false,
            max_memory_restart: '500M'
        }
    ]
};
