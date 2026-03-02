#!/bin/bash

# Kill existing sessions to start fresh (Optional, maybe risky if user has stuff running. Let's ask or just create if missing)
# For this task, "create terminales... cuantas sean necesarias", so I will ensure they exist.

# 1. Create SOMA_PROD session (Detached)
if ! tmux has-session -t SOMA_PROD 2>/dev/null; then
    echo "Creating SOMA_PROD session..."
    
    # Window 0: Backend
    tmux new-session -d -s SOMA_PROD -n backend-prod
    tmux send-keys -t SOMA_PROD:backend-prod "cd /opt/soma/backend" C-m
    tmux send-keys -t SOMA_PROD:backend-prod "echo 'Ready to start Backend. Run: npm run build && npm run start:prod'" C-m
    # Pre-type the command but don't execute (no C-m at end)
    tmux send-keys -t SOMA_PROD:backend-prod "npm run build && npm run start:prod"

    # Window 1: Frontend
    tmux new-window -t SOMA_PROD -n frontend-prod
    tmux send-keys -t SOMA_PROD:frontend-prod "cd /opt/soma/frontend" C-m
    tmux send-keys -t SOMA_PROD:frontend-prod "echo 'Ready to start Frontend. Run: npm run build && npm start'" C-m
    # Pre-type command
    tmux send-keys -t SOMA_PROD:frontend-prod "npm run build && npm start"
    
    echo "SOMA_PROD created with windows: backend-prod, frontend-prod."
else
    echo "SOMA_PROD session already exists. Skipping creation."
fi

# 2. Create SOMA_DEV session
if ! tmux has-session -t SOMA_DEV 2>/dev/null; then
    echo "Creating SOMA_DEV session..."
    tmux new-session -d -s SOMA_DEV -n playground
    tmux send-keys -t SOMA_DEV:playground "cd /opt/soma" C-m
    tmux send-keys -t SOMA_DEV:playground "echo 'Development environment ready. You can run \"npm run dev\" in frontend folder here if needed.'" C-m
    
    echo "SOMA_DEV created."
else
    echo "SOMA_DEV session already exists."
fi

echo "==================================================="
echo "Setup Complete!"
echo "Use 'tmux ls' to see sessions."
echo "Use 'tmux attach -t SOMA_PROD' to manage production."
echo "==================================================="
