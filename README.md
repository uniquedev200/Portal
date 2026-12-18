# Avengers Doomsday — Battleworld Protocol Platform

Full-stack Lab LAN event platform, hidden Admin Command Center (`/fishnchips`), Main Projector Board (`/projector`), Standalone HTTPS Mobile Doom-Tracer (`tracker/`), forensic artifact generator (`generate_artifacts.py`), and ESP32/Pico W hardware scripts (`hardware/`).

## Quickstart (Lab LAN Server)

1. **Generate Forensic Evidence Archives:**
   ```bash
   python generate_artifacts.py
   ```
   Outputs all 5 ZIP packs into `backend/static/artifacts/`.

2. **Start the Lab LAN Server:**
   ```bash
   cd backend
   uvicorn main:app --host 0.0.0.0 --port 8000
   ```
   *(The React frontend is already pre-built into `frontend/dist/`. If you modify `frontend/src/`, rebuild with `cd frontend && npm run build`.)*

3. **Access URLs:**
   - **Participant Portal:** `http://<LAN-IP>:8000/` (auto-binds PC by IP last octet `01`–`60`; includes Team PIN login fallback on localhost)
   - **Main Projector Board:** `http://<LAN-IP>:8000/projector`
   - **Admin Command Center:** `http://<LAN-IP>:8000/fishnchips` (default credentials: `admin` / `fishnchips`, configurable via `DOOM_ADMIN_USER` & `DOOM_ADMIN_PASS`)
   - **Standalone Mobile Doom-Tracer:** Host `tracker/` on an HTTPS origin (or test locally at `http://<LAN-IP>:8000/tracker/`) and set the HTTPS URL in `/fishnchips`.
