#!/bin/bash
# SOMA Production Launcher - tmux version
# Usage: ./start-soma.sh

SESSION_NAME="soma"

# Kill existing session if exists
tmux kill-session -t $SESSION_NAME 2>/dev/null

# Create new tmux session with backend window
tmux new-session -d -s $SESSION_NAME -n backend

# Backend: build and start
tmux send-keys -t $SESSION_NAME:backend "cd /opt/soma/backend && npm run build && node dist/main.js" Enter

# Create frontend window
tmux new-window -t $SESSION_NAME -n frontend

# Frontend: build and start  
tmux send-keys -t $SESSION_NAME:frontend "cd /opt/soma/frontend && npm run build && npm run start" Enter

echo "✅ SOMA iniciado en tmux session '$SESSION_NAME'"
echo ""
echo "Comandos útiles:"
echo "  tmux attach -t $SESSION_NAME     # Ver los procesos"
echo "  Ctrl+B, n                        # Cambiar entre ventanas"
echo "  Ctrl+B, d                        # Desconectarse (procesos siguen corriendo)"
echo ""
