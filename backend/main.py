from fastapi import FastAPI, BackgroundTasks
from pydantic import BaseModel
from typing import Optional
import smtplib
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from playwright.async_api import async_playwright
import asyncio
import json
from pathlib import Path
from apscheduler.schedulers.asyncio import AsyncIOScheduler

app = FastAPI()
scheduler = AsyncIOScheduler()
DATA_FILE = Path("monitors.json")

# Email config - update with your credentials
SMTP_SERVER = "smtp.gmail.com"
SMTP_PORT = 465
SMTP_EMAIL = "<your-email@gmail.com>"
SMTP_PASSWORD = "<your-app-password>"


class Monitor(BaseModel):
    url: str
    featureName: str
    email: str
    selector: str
    currentValue: Optional[str] = None
    previousValue: Optional[str] = None


class MonitorList(BaseModel):
    monitors: list[Monitor]


def load_monitors() -> list[dict]:
    if DATA_FILE.exists():
        return json.loads(DATA_FILE.read_text())
    return []


def save_monitors(monitors: list[dict]):
    DATA_FILE.write_text(json.dumps(monitors, indent=2))


def send_email(to_email: str, feature_name: str, url: str, old_val: str, new_val: str):
    msg = MIMEMultipart()
    msg["From"] = SMTP_EMAIL
    msg["To"] = to_email
    msg["Subject"] = f"Change Detected: {feature_name}"
    
    body = f"""
    A change was detected on your monitored page.
    
    Feature: {feature_name}
    URL: {url}
    
    Previous Value: {old_val or 'N/A'}
    Current Value: {new_val}
    
    - Web Page Monitor
    """
    msg.attach(MIMEText(body, "plain"))
    
    with smtplib.SMTP_SSL(SMTP_SERVER, SMTP_PORT) as server:
        server.login(SMTP_EMAIL, SMTP_PASSWORD)
        server.send_message(msg)


async def extract_value(url: str, selector: str) -> Optional[str]:
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        page = await browser.new_page()
        try:
            await page.goto(url, timeout=30000)
            await page.wait_for_load_state("networkidle")
            el = await page.query_selector(selector)
            if el:
                return (await el.text_content()).strip()
        except Exception as e:
            print(f"Error extracting {url}: {e}")
        finally:
            await browser.close()
    return None


async def check_monitors():
    monitors = load_monitors()
    updated = False
    
    for m in monitors:
        new_value = await extract_value(m["url"], m["selector"])
        if new_value is None:
            continue
        
        if m.get("currentValue") and new_value != m["currentValue"]:
            # Change detected
            send_email(m["email"], m["featureName"], m["url"], m["currentValue"], new_value)
            m["previousValue"] = m["currentValue"]
            updated = True
        
        if new_value != m.get("currentValue"):
            m["currentValue"] = new_value
            updated = True
    
    if updated:
        save_monitors(monitors)


@app.on_event("startup")
async def startup():
    scheduler.add_job(check_monitors, "interval", hours=24)
    scheduler.start()


@app.post("/monitors")
async def add_monitors(data: MonitorList):
    existing = load_monitors()
    existing_urls = {(m["url"], m["selector"]) for m in existing}
    
    for m in data.monitors:
        if (m.url, m.selector) not in existing_urls:
            existing.append(m.dict())
    
    save_monitors(existing)
    return {"status": "ok", "count": len(existing)}


@app.get("/monitors")
async def get_monitors():
    return load_monitors()


@app.delete("/monitors/{index}")
async def delete_monitor(index: int):
    monitors = load_monitors()
    if 0 <= index < len(monitors):
        monitors.pop(index)
        save_monitors(monitors)
    return {"status": "ok"}


@app.post("/check-now")
async def check_now(background_tasks: BackgroundTasks):
    background_tasks.add_task(check_monitors)
    return {"status": "checking"}
