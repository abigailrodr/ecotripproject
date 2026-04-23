#!/bin/bash
set -e

echo "============================================"
echo "  EcoTrip — Sustainable Travel Planner"
echo "============================================"
echo ""

# Check for .env files
if [ ! -f backend/.env ]; then
  echo "⚠  backend/.env not found. Copying from .env.example..."
  cp backend/.env.example backend/.env
  echo "   Please edit backend/.env with your database and API credentials."
fi

if [ ! -f frontend/.env ]; then
  echo "⚠  frontend/.env not found. Copying from .env.example..."
  cp frontend/.env.example frontend/.env
fi

# Install dependencies
echo ""
echo "Installing backend dependencies..."
cd backend && npm install
echo ""

echo "Installing frontend dependencies..."
cd ../frontend && npm install
cd ..

echo ""
echo "============================================"
echo "  Setup complete!"
echo ""
echo "  Next steps:"
echo "  1. Create the PostgreSQL database:"
echo "     createdb ecotrip"
echo ""
echo "  2. Edit backend/.env with your credentials"
echo ""
echo "  3. Run database migrations and seed:"
echo "     cd backend && npm run setup"
echo ""
echo "  4. Start the backend:"
echo "     cd backend && npm run dev"
echo ""
echo "  5. Start the frontend (new terminal):"
echo "     cd frontend && npm run dev"
echo ""
echo "  Backend: http://localhost:8001"
echo "  Frontend: http://localhost:5174"
echo "============================================"
