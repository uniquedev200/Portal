import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = BASE_DIR.parent
DATA_DIR = BASE_DIR / "data"
DATA_DIR.mkdir(parents=True, exist_ok=True)

DB_PATH = os.getenv("DOOM_DB_PATH", str(DATA_DIR / "doomportal.db"))
DATABASE_URL = os.getenv(
    "DOOM_DATABASE_URL",
    "postgresql://postgres.quyvoqpgvnllfimexllo:dhurandhar123@aws-0-eu-west-1.pooler.supabase.com:5432/postgres",
)
ADMIN_USERNAME = os.getenv("DOOM_ADMIN_USER", "admin")
ADMIN_PASSWORD = os.getenv("DOOM_ADMIN_PASS", "fishnchips")
ADMIN_SECRET = os.getenv("DOOM_ADMIN_SECRET", "latveria-battleworld-secret-2026")
CENTRAL_SERVER_KEY = os.getenv("DOOM_CENTRAL_KEY", "BATTLEWORLD-USB-KEY-2026")

SYSTEM_MIN = int(os.getenv("DOOM_SYS_MIN", "1"))
SYSTEM_MAX = int(os.getenv("DOOM_SYS_MAX", "60"))

STATIC_ARTIFACTS_DIR = BASE_DIR / "static" / "artifacts"
STATIC_MEDIA_DIR = BASE_DIR / "static" / "media"
FRONTEND_DIST_DIR = PROJECT_ROOT / "frontend" / "dist"
TRACKER_DIR = PROJECT_ROOT / "tracker"
