# Web Page Monitor

## Chrome Extension Setup

1. Open Chrome and go to `chrome://extensions/`
2. Enable "Developer mode" (top right)
3. Click "Load unpacked" and select the `extension` folder
4. The extension icon will appear in your toolbar

## Backend Setup

```bash
cd backend
pip install -r requirements.txt
playwright install chromium

# Update SMTP credentials in main.py
# For Gmail, use an App Password: https://myaccount.google.com/apppasswords

uvicorn main:app --reload
```

## Usage

1. Click extension icon → Start Session
2. Navigate to a page you want to monitor
3. Enter a feature name (e.g., "Price")
4. Enter your email for notifications
5. Click "Select Element on Page" → click the element you want to track
6. Click "Add to Monitor List"
7. Repeat for other pages/elements
8. Click "Sync to Backend" to save monitors

The backend checks all monitors every 24 hours and sends email notifications only when changes are detected.

## API Endpoints

- `POST /monitors` - Add monitors from extension
- `GET /monitors` - List all monitors
- `DELETE /monitors/{index}` - Remove a monitor
- `POST /check-now` - Trigger immediate check
