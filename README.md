# Web Page Monitor

A Chrome extension for monitoring web page elements with real-time tracking, customizable intervals, and email notifications.

## Features

### Extension
- **Session Control**: Start/Stop toggle for monitoring sessions
- **Time Intervals**: 1 min, 5 min, or custom (H:M:S)
- **Visual Element Selector**: Click to select any element on the page (box model highlighting)
- **Monitor Cards**: Live countdown timers, current values, status indicators (green/red)
- **Local Storage**: Persists monitors and email across sessions
- **Backend Sync**: Send monitors to backend for scheduled checking

### Backend
- **Dual Extraction**: Fast HTTP requests first, Playwright fallback for JS-rendered pages
- **Change Detection**: Diff-based comparison with history tracking
- **Email Notifications**: SMTP integration (Gmail supported)
- **Scheduled Checks**: APScheduler for periodic monitoring (5 min + 24 hour intervals)
- **REST API**: Full CRUD operations for monitors

## Installation

### Chrome Extension

1. Open Chrome and go to `chrome://extensions/`
2. Enable **Developer mode** (top right toggle)
3. Click **Load unpacked**
4. Select the `extension` folder
5. The extension icon will appear in your toolbar

### Backend

```bash
cd backend

# Create virtual environment (recommended)
python -m venv venv
source venv/bin/activate  # Linux/Mac
# or: venv\Scripts\activate  # Windows

# Install dependencies
pip install -r requirements.txt

# Install Playwright browsers
playwright install chromium

# Configure email (edit main.py)
# For Gmail, create an App Password: https://myaccount.google.com/apppasswords
# Update SMTP_EMAIL and SMTP_PASSWORD in main.py

# Run server
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

## Usage

### Quick Start

1. Click the extension icon in Chrome toolbar
2. Toggle **ON** to start a session
3. Navigate to a page you want to monitor
4. Set your preferred check interval (1 min, 5 min, or custom)
5. Click **Select Element on Page**
6. Click on the element you want to track (price, stock status, etc.)
7. Enter a feature name (e.g., "Amazon Price")
8. Enter your email and click **Save**
9. Click **Add Monitor**
10. Repeat for other pages/elements
11. Click **Sync to Backend** to enable server-side monitoring

### Monitor Cards

Each monitor card shows:
- Feature name
- Page URL
- Current value
- Live countdown timer
- Status indicator:
  - 🟢 Green = Active and working
  - 🔴 Red = Error (selector issue)
  - 🟡 Yellow = Inactive (tab not open)

### Session Management

- **Toggle ON**: Start monitoring session
- **Toggle OFF**: Syncs to backend and clears local data

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/` | API status |
| GET | `/monitors` | List all monitors |
| POST | `/monitors` | Add monitors from extension |
| DELETE | `/monitors/{id}` | Remove a monitor |
| POST | `/check-now` | Trigger immediate check |
| POST | `/notify-change` | Send change notification |
| GET | `/history/{id}` | Get change history |
| GET | `/health` | Health check |

## Configuration

### Email Setup (Gmail)

1. Go to [Google App Passwords](https://myaccount.google.com/apppasswords)
2. Generate a new app password for "Mail"
3. Update `backend/main.py`:

```python
SMTP_EMAIL = "your-email@gmail.com"
SMTP_PASSWORD = "your-16-char-app-password"
```

### Check Intervals

Backend runs two scheduled jobs:
- Every 5 minutes: Quick check for all monitors
- Every 24 hours: Full check with notifications

Modify in `main.py`:
```python
scheduler.add_job(check_all_monitors, "interval", minutes=5)
scheduler.add_job(check_all_monitors, "interval", hours=24)
```

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    Chrome Extension                          │
├─────────────────────────────────────────────────────────────┤
│  popup.html/js    │  content.js      │  background.js       │
│  - UI Controls    │  - Element       │  - Alarms            │
│  - Monitor Cards  │    Selection     │  - Notifications     │
│  - Local Storage  │  - Value Extract │  - Backend Sync      │
└────────────────────────────┬────────────────────────────────┘
                             │ HTTP/REST
                             ▼
┌─────────────────────────────────────────────────────────────┐
│                    FastAPI Backend                           │
├─────────────────────────────────────────────────────────────┤
│  Extraction          │  Scheduling      │  Notifications     │
│  - httpx (fast)      │  - APScheduler   │  - SMTP Email      │
│  - Playwright (JS)   │  - 5min/24hr     │  - Change Diff     │
│  - selectolax parse  │                  │                    │
└─────────────────────────────────────────────────────────────┘
```

## Troubleshooting

### Extension Issues

**Element not selecting:**
- Make sure you're not on a `chrome://` page
- Try refreshing the page before selecting

**Monitor shows "Error" status:**
- The CSS selector may be invalid
- The page structure may have changed
- Try re-selecting the element

**Values not updating:**
- Ensure the tab with the monitored page is open
- Check if the page requires login

### Backend Issues

**Playwright errors:**
```bash
playwright install chromium
playwright install-deps  # Linux only
```

**Email not sending:**
- Verify SMTP credentials
- For Gmail, ensure you're using an App Password
- Check firewall/network allows SMTP connections

**selectolax import error:**
```bash
pip install selectolax
```

## Development

### Extension Structure
```
extension/
├── manifest.json      # Extension config
├── popup.html         # Main UI
├── popup.js           # UI logic
├── styles.css         # Modern dark theme
├── content.js         # Element selection
├── selector.css       # Selection overlay styles
├── background.js      # Service worker
└── icons/             # Extension icons
```

### Backend Structure
```
backend/
├── main.py            # FastAPI application
├── requirements.txt   # Python dependencies
├── monitors.json      # Persisted monitors (auto-created)
└── history.json       # Change history (auto-created)
```

## License

MIT
