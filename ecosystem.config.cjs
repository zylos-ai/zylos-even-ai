const path = require('path');
const os = require('os');

module.exports = {
  apps: [{
    name: 'zylos-even-ai',
    script: 'src/index.js',
    cwd: path.join(os.homedir(), 'zylos/.claude/skills/even-ai'),
    env: {
      NODE_ENV: 'production'
    },
    // Restart on failure
    autorestart: true,
    max_restarts: 10,
    restart_delay: 5000,
    // Logs managed by PM2
    error_file: path.join(os.homedir(), 'zylos/components/even-ai/logs/error.log'),
    out_file: path.join(os.homedir(), 'zylos/components/even-ai/logs/out.log'),
    log_date_format: 'YYYY-MM-DD HH:mm:ss'
  }]
};
