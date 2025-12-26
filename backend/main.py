from fastapi import FastAPI, BackgroundTasks, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, EmailStr
from typing import Optional
import smtplib
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from playwright.async_api import async_playwright
import httpx
import json
import re
import difflib
from pathlib import Path
from datetime import datetime
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from contextlib import asynccontextmanager

# Configuration
DATA_FILE = Path("monitors.json")
HISTORY_FILE = Path("history.json")

# Email config - UPDATE THESE
SMTP_SERVER = "smtp.gmail.com"
SMTP_PORT = 465
SMTP_EMAIL = "<your-email@gmail.com>"
SMTP_PASSWORD = "<your-app-password>"  # Use Gmail App Password

scheduler = AsyncIOScheduler()


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup
    scheduler.add_job(check_all_monitors, "interval", hours=24, id="daily_check")
    scheduler.add_job(check_all_monitors, "interval", minutes=5, id="frequent_check")
    scheduler.start()
    yield
    # Shutdown
    scheduler.shutdown()


app = FastAPI(title="Web Monitor API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# Models
class Monitor(BaseModel):
    id: Optional[str] = None
    url: str
    featureName: str
    email: str
    selector: str
    interval: Optional[int] = 300
    currentValue: Optional[str] = None
    previousValue: Optional[str] = None
    status: Optional[str] = "active"
    lastCheck: Optional[int] = None
    countdown: Optional[int] = None


class MonitorList(BaseModel):
    monitors: list[Monitor]


class ChangeNotification(BaseModel):
    email: str
    featureName: str
    url: str
    oldValue: Optional[str]
    newValue: str


# Data persistence
def load_monitors() -> list[dict]:
    if DATA_FILE.exists():
        try:
            return json.loads(DATA_FILE.read_text())
        except:
            return []
    return []


def save_monitors(monitors: list[dict]):
    DATA_FILE.write_text(json.dumps(monitors, indent=2, default=str))


def load_history() -> dict:
    if HISTORY_FILE.exists():
        try:
            return json.loads(HISTORY_FILE.read_text())
        except:
            return {}
    return {}


def save_history(history: dict):
    HISTORY_FILE.write_text(json.dumps(history, indent=2, default=str))


# Email sending
def send_email(to_email: str, subject: str, body: str) -> bool:
    if SMTP_EMAIL.startswith("<"):
        print(f"[EMAIL SKIPPED] SMTP not configured. Would send to {to_email}: {subject}")
        return False

    try:
        msg = MIMEMultipart()
        msg["From"] = f"Web Monitor <{SMTP_EMAIL}>"
        msg["To"] = to_email
        msg["Subject"] = subject
        msg.attach(MIMEText(body, "plain"))

        with smtplib.SMTP_SSL(SMTP_SERVER, SMTP_PORT) as server:
            server.login(SMTP_EMAIL, SMTP_PASSWORD)
            server.send_message(msg)
        print(f"[EMAIL SENT] To: {to_email}, Subject: {subject}")
        return True
    except Exception as e:
        print(f"[EMAIL ERROR] {e}")
        return False


def send_change_notification(email: str, feature: str, url: str, old_val: str, new_val: str):
    subject = f"🔔 Change Detected: {feature}"
    
    # Generate diff if both values exist
    diff_text = ""
    if old_val and new_val:
        diff = list(difflib.unified_diff(
            old_val.splitlines(keepends=True),
            new_val.splitlines(keepends=True),
            fromfile='Previous',
            tofile='Current',
            lineterm=''
        ))
        if diff:
            diff_text = f"\n\nDiff:\n{''.join(diff[:20])}"

    body = f"""
A change was detected on your monitored page.

Feature: {feature}
URL: {url}
Time: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}

Previous Value:
{old_val or 'N/A'}

Current Value:
{new_val}
{diff_text}

---
Web Page Monitor
"""
    send_email(email, subject, body)


# Value extraction
async def extract_with_requests(url: str, selector: str) -> Optional[str]:
    """Try simple HTTP request first (faster, less resource intensive)"""
    try:
        async with httpx.AsyncClient(timeout=15, follow_redirects=True) as client:
            resp = await client.get(url, headers={
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0"
            })
            if resp.status_code == 200:
                from selectolax.parser import HTMLParser
                tree = HTMLParser(resp.text)
                
                # Handle CSS selector
                node = tree.css_first(selector)
                if node:
                    return node.text(strip=True)
    except ImportError:
        pass  # selectolax not installed, skip to playwright
    except Exception as e:
        print(f"[REQUESTS] Failed for {url}: {e}")
    return None


async def extract_with_playwright(url: str, selector: str) -> Optional[str]:
    """Fallback to Playwright for JS-rendered pages"""
    try:
        async with async_playwright() as p:
            browser = await p.chromium.launch(headless=True)
            page = await browser.new_page()
            
            await page.goto(url, timeout=30000, wait_until="domcontentloaded")
            await page.wait_for_timeout(2000)  # Wait for JS
            
            # Try CSS selector
            el = await page.query_selector(selector)
            if el:
                text = await el.text_content()
                await browser.close()
                return text.strip() if text else None
            
            await browser.close()
    except Exception as e:
        print(f"[PLAYWRIGHT] Failed for {url}: {e}")
    return None


async def extract_value(url: str, selector: str) -> tuple[Optional[str], str]:
    """Extract value using best available method. Returns (value, method_used)"""
    
    # Try simple request first
    value = await extract_with_requests(url, selector)
    if value:
        return value, "requests"
    
    # Fallback to Playwright
    value = await extract_with_playwright(url, selector)
    if value:
        return value, "playwright"
    
    return None, "failed"


def clean_value(value: str) -> str:
    """Clean extracted value"""
    if not value:
        return ""
    # Remove extra whitespace
    value = re.sub(r'\s+', ' ', value).strip()
    return value


def values_differ(old: str, new: str) -> bool:
    """Check if values are meaningfully different"""
    if not old or not new:
        return old != new
    
    # Normalize for comparison
    old_clean = re.sub(r'\s+', '', old.lower())
    new_clean = re.sub(r'\s+', '', new.lower())
    
    return old_clean != new_clean


# Background tasks
async def check_all_monitors():
    """Check all monitors for changes"""
    print(f"[CHECK] Starting monitor check at {datetime.now()}")
    monitors = load_monitors()
    history = load_history()
    updated = False
    
    for m in monitors:
        url = m.get("url")
        selector = m.get("selector")
        monitor_id = m.get("id", f"{url}:{selector}")
        
        print(f"[CHECK] Checking: {m.get('featureName')} - {url}")
        
        new_value, method = await extract_value(url, selector)
        
        if new_value is None:
            m["status"] = "error"
            print(f"[CHECK] Failed to extract value")
            continue
        
        new_value = clean_value(new_value)
        old_value = m.get("currentValue")
        
        if old_value and values_differ(old_value, new_value):
            print(f"[CHANGE] {m.get('featureName')}: '{old_value[:50]}' -> '{new_value[:50]}'")
            
            # Send notification
            send_change_notification(
                m.get("email"),
                m.get("featureName"),
                url,
                old_value,
                new_value
            )
            
            # Store in history
            if monitor_id not in history:
                history[monitor_id] = []
            history[monitor_id].append({
                "timestamp": datetime.now().isoformat(),
                "oldValue": old_value,
                "newValue": new_value
            })
            
            m["previousValue"] = old_value
            updated = True
        
        if new_value != m.get("currentValue"):
            m["currentValue"] = new_value
            m["status"] = "active"
            m["lastCheck"] = int(datetime.now().timestamp() * 1000)
            updated = True
    
    if updated:
        save_monitors(monitors)
        save_history(history)
    
    print(f"[CHECK] Completed. Updated: {updated}")


# API Endpoints
@app.get("/")
async def root():
    return {"status": "ok", "service": "Web Monitor API"}


@app.post("/monitors")
async def add_monitors(data: MonitorList):
    """Add or update monitors from extension"""
    existing = load_monitors()
    existing_keys = {(m["url"], m["selector"]) for m in existing}
    
    added = 0
    for m in data.monitors:
        key = (m.url, m.selector)
        if key not in existing_keys:
            monitor_dict = m.model_dump()
            if not monitor_dict.get("id"):
                monitor_dict["id"] = f"{int(datetime.now().timestamp() * 1000)}"
            existing.append(monitor_dict)
            existing_keys.add(key)
            added += 1
        else:
            # Update existing
            for em in existing:
                if em["url"] == m.url and em["selector"] == m.selector:
                    em["email"] = m.email
                    em["featureName"] = m.featureName
                    em["interval"] = m.interval
                    break
    
    save_monitors(existing)
    return {"status": "ok", "total": len(existing), "added": added}


@app.get("/monitors")
async def get_monitors():
    """List all monitors"""
    return load_monitors()


@app.delete("/monitors/{monitor_id}")
async def delete_monitor(monitor_id: str):
    """Remove a monitor by ID or index"""
    monitors = load_monitors()
    
    # Try by ID first
    new_monitors = [m for m in monitors if m.get("id") != monitor_id]
    
    # If no change, try by index
    if len(new_monitors) == len(monitors):
        try:
            idx = int(monitor_id)
            if 0 <= idx < len(monitors):
                monitors.pop(idx)
                new_monitors = monitors
        except ValueError:
            raise HTTPException(status_code=404, detail="Monitor not found")
    
    save_monitors(new_monitors)
    return {"status": "ok", "remaining": len(new_monitors)}


@app.post("/check-now")
async def check_now(background_tasks: BackgroundTasks):
    """Trigger immediate check of all monitors"""
    background_tasks.add_task(check_all_monitors)
    return {"status": "checking", "message": "Check started in background"}


@app.post("/notify-change")
async def notify_change(data: ChangeNotification):
    """Send change notification email (called by extension)"""
    send_change_notification(
        data.email,
        data.featureName,
        data.url,
        data.oldValue,
        data.newValue
    )
    return {"status": "ok"}


@app.get("/history/{monitor_id}")
async def get_history(monitor_id: str):
    """Get change history for a monitor"""
    history = load_history()
    return history.get(monitor_id, [])


@app.get("/health")
async def health():
    """Health check endpoint"""
    return {
        "status": "healthy",
        "monitors_count": len(load_monitors()),
        "scheduler_running": scheduler.running
    }


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
