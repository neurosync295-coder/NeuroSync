#!/usr/bin/env python3
"""Generate NeuroSync PPT presentation with mock screenshots."""
import os
from PIL import Image, ImageDraw, ImageFont
from pptx import Presentation
from pptx.util import Inches, Pt, Emu
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.enum.shapes import MSO_SHAPE
from pptx.oxml.ns import qn

# ── Theme colors (Obsidian Stream) ──────────────────────────────────────────
BG_DARK      = RGBColor(0x0D, 0x0D, 0x0E)   # Obsidian Dark
BG_SECONDARY = RGBColor(0x1A, 0x1A, 0x1B)
ACCENT       = RGBColor(0xF9, 0x73, 0x16)   # Signal Orange
SKY_CYAN     = RGBColor(0x38, 0xBD, 0xF8)
EMERALD      = RGBColor(0x10, 0xB9, 0x81)
AMBER        = RGBColor(0xFB, 0xBF, 0x24)
RED          = RGBColor(0xEF, 0x44, 0x44)
ZINC         = RGBColor(0xA1, 0xA1, 0xAA)
WHITE        = RGBColor(0xFF, 0xFF, 0xFF)
TEXT_PRIMARY = RGBColor(0xFF, 0xFF, 0xFF)
TEXT_SECONDARY = RGBColor(0xC0, 0xC0, 0xC0)
BORDER       = RGBColor(0x2A, 0x2A, 0x2B)

SCREEN_DIR = "ppt_screenshots"
os.makedirs(SCREEN_DIR, exist_ok=True)

# ── Font helpers ────────────────────────────────────────────────────────────
def load_font(size, bold=True):
    candidates = [
        "C:/Windows/Fonts/segoeui.ttf",
        "C:/Windows/Fonts/arial.ttf",
        "C:/Windows/Fonts/calibri.ttf",
    ]
    for path in candidates:
        if os.path.exists(path):
            return ImageFont.truetype(path, size, index=0)
    return ImageFont.load_default()

def draw_text(d, pos, text, font, fill, anchor="mm"):
    d.text(pos, text, font=font, fill=fill, anchor=anchor)

# ── Mock screenshot generators ──────────────────────────────────────────────

def save_img(img, name):
    path = os.path.join(SCREEN_DIR, name)
    img.save(path)
    print(f"  saved {path}")
    return path

def dash_focus_timer(user="Aditya_4", level=3, points=842, session_min=24):
    """Dashboard with focus timer in use."""
    W, H = 1280, 720
    img = Image.new("RGB", (W, H), BG_DARK)
    d = ImageDraw.Draw(img)

    # Header bar
    d.rectangle([0, 0, W, 80], fill=BG_SECONDARY)
    f_big = load_font(34)
    f_small = load_font(20)
    draw_text(d, (40, 40), f"Welcome back, {user}", f_big, TEXT_PRIMARY)
    draw_text(d, (40, 70), "Track your progress and stay focused on your goals.", f_small, TEXT_SECONDARY)

    # Stat cards
    cards = [
        ("Focus Points", str(points), ACCENT, "stars", f"Level {level}"),
        ("Total Sessions", "47", SKY_CYAN, "event", "This month"),
        ("Current Streak", "6 days", EMERALD, "local_fire_department", "Active"),
        ("Focus Time", "12.5 hrs", AMBER, "access_time", "This week"),
    ]
    cx, cy, cw, ch = 40, 140, 290, 160
    for i, (title, val, color, icon, sub) in enumerate(cards):
        x = cx + i * (cw + 30)
        d.rounded_rectangle([x, cy, x + cw, cy + ch], radius=16, fill=BG_SECONDARY, outline=BORDER, width=2)
        draw_text(d, (x + 20, cy + 20), icon, load_font(36), color)
        draw_text(d, (x + 20, cy + 70), title, load_font(18), TEXT_SECONDARY)
        draw_text(d, (x + 20, cy + 100), val, load_font(32, bold=True), color)
        draw_text(d, (x + 20, cy + 140), sub, load_font(16), ZINC)

    # Focus timer panel (large, center-right)
    tx, ty, tw, th = 400, 330, 840, 340
    d.rounded_rectangle([tx, ty, tx + tw, ty + th], radius=20, fill=BG_SECONDARY, outline=ACCENT, width=3)
    d.rectangle([tx, ty, tx + tw, ty + 60], fill=BG_SECONDARY)
    draw_text(d, (tx + 30, ty + 30), "FOCUS TIMER — 25:00", load_font(24, bold=True), ACCENT)

    # Big clock
    f_clock = load_font(110, bold=True)
    draw_text(d, (tx + tw // 2, ty + 160), "24:58", f_clock, WHITE)

    # Preset chips
    f_chip = load_font(18)
    presets = ["15M", "25M", "30M", "45M"]
    px = tx + 40
    for p in presets:
        d.rounded_rectangle([px, ty + 280, px + 70, ty + 320], radius=10, fill=ACCENT if p == "25M" else BG_SECONDARY, outline=ACCENT, width=2)
        draw_text(d, (px + 35, ty + 300), p, f_chip, WHITE if p == "25M" else ACCENT)
        px += 85

    # Subject chips
    subjects = ["Mathematics", "Physics", "Computer Science", "Biology"]
    sx = tx + 40
    for s in subjects:
        tw2 = d.textlength(s, font=f_chip)
        d.rounded_rectangle([sx, ty + 280 + 45, sx + tw2 + 30, ty + 280 + 85], radius=10, fill=BG_SECONDARY, outline=SKY_CYAN, width=2)
        draw_text(d, (sx + 15, ty + 280 + 65), s, f_chip, SKY_CYAN)
        sx += tw2 + 50

    # Goal modal overlay (partial)
    gx, gy = tx + 430, ty + 40
    d.rounded_rectangle([gx, gy, gx + 340, gy + 200], radius=12, fill=BG_SECONDARY, outline=ACCENT, width=2)
    draw_text(d, (gx + 20, gy + 20), "Session Goal", load_font(18, bold=True), TEXT_PRIMARY)
    draw_text(d, (gx + 20, gy + 50), "Complete Class 10 Mathematics revision", load_font(16), TEXT_SECONDARY)
    draw_text(d, (gx + 20, gy + 80), "Planned end: 02:15 PM", load_font(16), EMERALD)
    draw_text(d, (gx + 20, gy + 110), "Focus Shield: ACTIVE", load_font(16), RED)
    draw_text(d, (gx + 20, gy + 140), "Friend chat blocked", load_font(16), RED)

    return save_img(img, "01_dashboard_focus_timer.png")

def study_library(user="Aryan_11"):
    """Study library with multi-format resources."""
    W, H = 1280, 720
    img = Image.new("RGB", (W, H), BG_DARK)
    d = ImageDraw.Draw(img)

    d.rectangle([0, 0, W, 70], fill=BG_SECONDARY)
    f_big = load_font(32)
    f_small = load_font(18)
    draw_text(d, (40, 35), "Study Vault", f_big, TEXT_PRIMARY)
    draw_text(d, (W - 300, 35), f"User: {user}  |  Class 10", f_small, TEXT_SECONDARY)

    # Filter chips
    filters = ["ALL", "PDFS", "QUIZZES", "FLASHCARDS", "BOOKMARKED", "REVISED"]
    fx, fy = 40, 110
    f_chip = load_font(16)
    for i, flt in enumerate(filters):
        active = i == 0
        d.rounded_rectangle([fx, fy, fx + 110, fy + 40], radius=20, fill=ACCENT if active else BG_SECONDARY, outline=ACCENT if active else BORDER, width=2)
        draw_text(d, (fx + 55, fy + 20), flt, f_chip, WHITE if active else TEXT_SECONDARY)
        fx += 120

    # Progress counters
    draw_text(d, (40, 170), "Bookmarked: 12    Revised: 8", load_font(16), EMERALD)

    # Resource grid
    resources = [
        ("Mathematics — Quadratic Equations", "PDF", "Class 10", "foundation", 25),
        ("Physics — Laws of Motion", "Quiz", "Class 10", "core", 15),
        ("Chemistry — Periodic Table", "Flashcards", "Class 11", "hots", 20),
        ("Biology — Cell Structure", "Sheet", "Class 9", "foundation", 12),
        ("Computer Science — Python Loops", "Video", "Class 12", "core", 30),
        ("English — Grammar Rules", "PDF", "Class 10", "foundation", 18),
    ]
    gx, gy = 40, 220
    card_w, card_h = 390, 140
    for i, (title, rtype, cls, diff, mins) in enumerate(resources):
        x = gx + (i % 3) * (card_w + 25)
        y = gy + (i // 3) * (card_h + 25)
        d.rounded_rectangle([x, y, x + card_w, y + card_h], radius=12, fill=BG_SECONDARY, outline=BORDER, width=2)
        draw_text(d, (x + 20, y + 18), title, load_font(18, bold=True), TEXT_PRIMARY)
        # type badge
        tw2 = d.textlength(rtype, font=f_chip)
        d.rounded_rectangle([x + 20, y + 55, x + 20 + tw2 + 16, y + 85], radius=8, fill=ACCENT, outline=None)
        draw_text(d, (x + 28, y + 70), rtype, load_font(14, bold=True), WHITE)
        draw_text(d, (x + 200, y + 70), cls, f_chip, ZINC)
        draw_text(d, (x + 280, y + 70), f"{mins} min", f_chip, TEXT_SECONDARY)
        diff_color = {"foundation": EMERALD, "core": SKY_CYAN, "hots": RED}[diff]
        draw_text(d, (x + 20, y + 110), f"Difficulty: {diff.title()}", load_font(14), diff_color)
        draw_text(d, (x + 20, y + 130), "FOCUS READER  •  BOOKMARK", load_font(13), ACCENT)

    return save_img(img, "02_study_library.png")

def focus_pdf_reader():
    """Full-screen Focus PDF Reader."""
    W, H = 1280, 720
    img = Image.new("RGB", (W, H), BG_DARK)
    d = ImageDraw.Draw(img)

    # PDF viewer area (simulated page)
    d.rectangle([100, 80, 1080, 620], fill=RGBColor(0xF5, 0xF5, 0xF0))
    d.rectangle([100, 80, 1080, 130], fill=RGBColor(0xE0, 0xE0, 0xD8))
    f_title = load_font(24, bold=True)
    draw_text(d, (120, 95), "NCERT Class 10 Mathematics — Chapter 4: Quadratic Equations", f_title, RGBColor(0x33, 0x33, 0x33))
    f_body = load_font(18)
    draw_text(d, (120, 150), "4.1 Introduction", f_body, RGBColor(0x55, 0x55, 0x55))
    draw_text(d, (120, 185), "You know that...", f_body, RGBColor(0x33, 0x33, 0x33))
    draw_text(d, (120, 220), "A quadratic equation in the variable x is an equation of the form", f_body, RGBColor(0x33, 0x33, 0x33))
    draw_text(d, (150, 255), "ax² + bx + c = 0,  a ≠ 0", load_font(20, bold=True), ACCENT)

    # Overlay reader chrome
    d.rectangle([0, 620, W, 720], fill=RGBColor(0x0D, 0x0D, 0x0E))
    draw_text(d, (40, 640), "FOCUS READER  •  NCERT Class 10 Math", load_font(16, bold=True), ACCENT)
    draw_text(d, (W - 250, 640), "MARK REVISED    NEW TAB    CLOSE", load_font(14), TEXT_SECONDARY)

    # Floating timer pill
    d.rounded_rectangle([850, 130, 1000, 190], radius=16, fill=RGBColor(0x1A, 0x1A, 0x1B), outline=ACCENT, width=3)
    draw_text(d, (925, 150), "24:58", load_font(30, bold=True), WHITE)
    draw_text(d, (925, 175), "Focus Session Active", load_font(14), SKY_CYAN)

    # Pop-out settings (collapsed indicator)
    draw_text(d, (870, 210), "⟳ Auto-collapse in 28s", load_font(13), ZINC)

    return save_img(img, "03_focus_pdf_reader.png")

def focus_shield_banner():
    """Focus Shield chat banner."""
    W, H = 1280, 720
    img = Image.new("RGB", (W, H), BG_DARK)
    d = ImageDraw.Draw(img)

    # Chat interface
    d.rectangle([0, 0, W, 60], fill=BG_SECONDARY)
    f_big = load_font(28, bold=True)
    draw_text(d, (40, 30), "Social Sync — Friend Chat", f_big, TEXT_PRIMARY)

    # Focus Shield banner
    d.rectangle([40, 100, W - 40, 160], fill=RGBColor(0x7F, 0x1D, 0x1D), outline=RED, width=2)
    draw_text(d, (60, 115), "⚡ FOCUS SHIELD ACTIVE", load_font(18, bold=True), RED)
    draw_text(d, (60, 140), "Aditya_4 is in focus: 'Complete Class 10 Mathematics revision'  •  Ends 02:15 PM", load_font(16), TEXT_SECONDARY)
    draw_text(d, (W - 220, 130), "Chat locked until session ends", load_font(14), TEXT_SECONDARY)

    # Friend list
    fy = 200
    draw_text(d, (40, fy), "Friends (Focus Status)", load_font(18, bold=True), TEXT_SECONDARY)
    friends = [
        ("Aditya_4", "Focus • 02:15 PM", RED, True),
        ("Aryan_11", "Online", EMERALD, False),
        ("Priya_7", "Focus • Paused", AMBER, False),
    ]
    fy += 40
    for name, status, color, shield in friends:
        d.rounded_rectangle([40, fy, 300, fy + 70], radius=10, fill=BG_SECONDARY, outline=BORDER, width=1)
        d.circle((60, fy + 35), 8, fill=color)
        draw_text(d, (85, fy + 20), name, load_font(16, bold=True), TEXT_PRIMARY)
        shield_txt = "🛡️ Shield" if shield else ""
        draw_text(d, (85, fy + 45), f"{status}   {shield_txt}", load_font(14), color)
        fy += 85

    # Chat area (locked)
    cy = 480
    d.rounded_rectangle([40, cy, W - 40, H - 40], radius=12, fill=BG_SECONDARY, outline=BORDER, width=1)
    draw_text(d, (60, cy + 30), "🔒 Incoming messages are blocked while Focus Shield is active.", load_font(16), TEXT_SECONDARY)
    draw_text(d, (60, cy + 60), "Resume or complete your focus session to unlock chat.", load_font(14), ZINC)
    d.rectangle([60, cy + 100, W - 60, cy + 140], fill=RGBColor(0x1A, 0x1A, 0x1B), outline=RED, width=1)
    draw_text(d, (70, cy + 115), "Message input disabled — Focus Shield lock", load_font(14), RED)

    return save_img(img, "04_focus_shield_banner.png")

def math_models():
    """Mathematical modelling engine charts."""
    W, H = 1280, 720
    img = Image.new("RGB", (W, H), BG_DARK)
    d = ImageDraw.Draw(img)

    d.rectangle([0, 0, W, 60], fill=BG_SECONDARY)
    f_big = load_font(28, bold=True)
    f_small = load_font(16)
    draw_text(d, (40, 30), "Mathematical Modelling Engine — 10 Slides", f_big, TEXT_PRIMARY)
    draw_text(d, (W - 400, 30), "User: Aryan_11  •  Class 10", f_small, TEXT_SECONDARY)

    # Slide cards (2 rows of 5)
    slides = [
        ("01", "Trend + Error", "SMA + OLS regression", ACCENT),
        ("02", "3-Way Ratio", "Session quality split", SKY_CYAN),
        ("03", "Vault Entropy", "Shannon entropy H_norm", EMERALD),
        ("04", "Access Model", "Poisson visit process", AMBER),
        ("05", "Attention Sim", "Fatigue curve E(t)", RED),
        ("06", "Mood 2D", "Valence-Arousal plane", SKY_CYAN),
        ("07", "Memory Decay", "Ebbinghaus curve", EMERALD),
        ("08", "Burnout Risk", "Logistic sigmoid P(z)", RED),
        ("09", "Golden Hour", "Circular peak hour θ", ACCENT),
        ("10", "Challenge Win", "Normal CDF P(Win)", EMERALD),
    ]
    cw, ch = 230, 130
    for i, (num, label, desc, color) in enumerate(slides):
        x = 40 + (i % 5) * (cw + 15)
        y = 90 + (i // 5) * (ch + 15)
        d.rounded_rectangle([x, y, x + cw, y + ch], radius=12, fill=BG_SECONDARY, outline=BORDER, width=2)
        d.rounded_rectangle([x, y, x + 50, y + 50], fill=color, radius=8)
        draw_text(d, (x + 25, y + 25), num, load_font(20, bold=True), WHITE, anchor="mm")
        draw_text(d, (x + 65, y + 18), label, load_font(18, bold=True), TEXT_PRIMARY)
        draw_text(d, (x + 65, y + 45), desc, load_font(14), TEXT_SECONDARY)
        # mini chart preview
        d.rectangle([x + 65, y + 70, x + cw - 15, y + ch - 15], fill=RGBColor(0x1A, 0x1A, 0x1B), outline=BORDER, width=1)
        draw_text(d, (x + cw - 40, y + ch - 25), "▶", load_font(16), color)

    return save_img(img, "05_math_models.png")

def badges_profile():
    """Badges and profile showcase."""
    W, H = 1280, 720
    img = Image.new("RGB", (W, H), BG_DARK)
    d = ImageDraw.Draw(img)

    d.rectangle([0, 0, W, 70], fill=BG_SECONDARY)
    f_big = load_font(30, bold=True)
    draw_text(d, (40, 35), "Profile & Rewards — Aditya_4", f_big, TEXT_PRIMARY)

    # Left: profile info
    lx, ly = 40, 120
    d.rounded_rectangle([lx, ly, lx + 340, 320], radius=16, fill=BG_SECONDARY, outline=BORDER, width=2)
    d.ellipse([lx + 40, ly + 30, lx + 130, ly + 120], fill=ACCENT)
    draw_text(d, (lx + 85, ly + 75), "A", load_font(40, bold=True), WHITE, anchor="mm")
    draw_text(d, (lx + 40, ly + 140), "Aditya Saha", load_font(22, bold=True), TEXT_PRIMARY)
    draw_text(d, (lx + 40, ly + 170), "Aditya_4  •  Class 10, Age 16", load_font(16), TEXT_SECONDARY)
    draw_text(d, (lx + 40, ly + 200), "Level 3 — Enthusiast", load_font(18, bold=True), EMERALD)
    draw_text(d, (lx + 40, ly + 230), "842 XP / 1500 to next level", load_font(16), SKY_CYAN)
    draw_text(d, (lx + 40, ly + 260), "Badges: 14 / 108", load_font(16), ZINC)

    # Right: featured badges grid
    rx, ry = 410, 120
    draw_text(d, (rx, ry), "Featured Badges (4 equipped)", load_font(18, bold=True), TEXT_SECONDARY)
    badges = [
        ("vault_visitor", "Vault Visitor", EMERALD),
        ("speedy_notes", "Speedy Notes", SKY_CYAN),
        ("theme_switch", "Theme Switch", AMBER),
        ("sound_sync", "Sound Sync", RED),
    ]
    bw = 120
    for i, (bid, label, color) in enumerate(badges):
        x = rx + i * (bw + 20)
        y = ry + 40
        d.rounded_rectangle([x, y, x + bw, y + bw], radius=12, fill=BG_SECONDARY, outline=color, width=2)
        d.ellipse([x + 30, y + 30, x + 30 + 60, y + 30 + 60], fill=color)
        draw_text(d, (x + bw // 2, y + bw - 25), label, load_font(13, bold=True), TEXT_PRIMARY, anchor="mm")

    # XP history chart
    cy = 460
    draw_text(d, (40, cy), "30-Day XP Trend", load_font(18, bold=True), TEXT_SECONDARY)
    # Simple bar chart
    import random
    random.seed(42)
    bx, by = 40, cy + 40
    bar_w, gap = 25, 8
    for i in range(30):
        h = random.randint(20, 140)
        d.rectangle([bx + i * (bar_w + gap), by + 140 - h, bx + i * (bar_w + gap) + bar_w, by + 140], fill=ACCENT)

    return save_img(img, "06_badges_profile.png")

def social_chat():
    """Social network P2P chat with challenges."""
    W, H = 1280, 720
    img = Image.new("RGB", (W, H), BG_DARK)
    d = ImageDraw.Draw(img)

    d.rectangle([0, 0, W, 60], fill=BG_SECONDARY)
    f_big = load_font(28, bold=True)
    draw_text(d, (40, 30), "Social Sync — Challenges & Leaderboard", f_big, TEXT_PRIMARY)

    # Challenge banner (top)
    d.rectangle([40, 90, W - 40, 150], fill=RGBColor(0x1A, 0x1A, 0x1B), outline=ACCENT, width=2)
    draw_text(d, (60, 105), "ACTIVE CHALLENGE: 7-Day Focus Sprint", load_font(18, bold=True), ACCENT)
    draw_text(d, (60, 130), "Aditya_4 vs Aryan_11  •  Highest Focus Time  •  Day 3 of 7", load_font(15), TEXT_SECONDARY)

    # Progress bars
    draw_text(d, (60, 165), "Aditya_4 — 8.2 hrs", load_font(14), SKY_CYAN)
    d.rectangle([200, 170, 500, 185], fill=RGBColor(0x1A, 0x1A, 0x1B), outline=SKY_CYAN, width=1)
    d.rectangle([200, 170, 200 + int(300 * 0.62), 185], fill=SKY_CYAN)
    draw_text(d, (60, 195), "Aryan_11 — 7.1 hrs", load_font(14), EMERALD)
    d.rectangle([200, 200, 500, 215], fill=RGBColor(0x1A, 0x1A, 0x1B), outline=EMERALD, width=1)
    d.rectangle([200, 200, 200 + int(300 * 0.54), 215], fill=EMERALD)

    # Leaderboard
    ly = 240
    draw_text(d, (40, ly), "Global Leaderboard", load_font(18, bold=True), TEXT_SECONDARY)
    leaders = [("1", "Aditya_4", "2,840 XP", ACCENT), ("2", "Aryan_11", "2,610 XP", SKY_CYAN), ("3", "Priya_7", "2,150 XP", EMERALD)]
    ly += 40
    for rank, name, xp, color in leaders:
        d.rounded_rectangle([40, ly, 400, ly + 50], radius=10, fill=BG_SECONDARY, outline=BORDER, width=1)
        draw_text(d, (60, ly + 25), f"#{rank}", load_font(18, bold=True), color)
        draw_text(d, (100, ly + 25), name, load_font(16, bold=True), TEXT_PRIMARY)
        draw_text(d, (300, ly + 25), xp, load_font(16), ZINC)
        ly += 60

    # Chat panel (right)
    cx = 460
    d.rounded_rectangle([cx, 90, W - 40, H - 40], radius=12, fill=BG_SECONDARY, outline=BORDER, width=2)
    draw_text(d, (cx + 20, 110), "P2P Chat with Aryan_11", load_font(16, bold=True), TEXT_SECONDARY)
    draw_text(d, (cx + 20, 140), "🛡️ Focus Shield active — messages blocked", load_font(14), RED)
    draw_text(d, (cx + 20, 500), "Type a message...", load_font(14), ZINC)

    return save_img(img, "07_social_chat.png")

def mood_selection():
    """Mood selection and neural assistant."""
    W, H = 1280, 720
    img = Image.new("RGB", (W, H), BG_DARK)
    d = ImageDraw.Draw(img)

    d.rectangle([0, 0, W, 70], fill=BG_SECONDARY)
    f_big = load_font(30, bold=True)
    draw_text(d, (40, 35), "Mood Check-In & Neural Assistant", f_big, TEXT_PRIMARY)

    # Mood grid
    moods = [
        ("Happy", EMERALD), ("Excited", SKY_CYAN), ("Ambitious", ACCENT),
        ("Confident", EMERALD), ("Calm", SKY_CYAN), ("Focused", ACCENT),
        ("Anxious", RED), ("Stressed", RED), ("Tired", AMBER),
        ("Sad", RGBColor(0x6B, 0x72, 0x80)), ("Lonely", RGBColor(0x6B, 0x72, 0x80)),
    ]
    mx, my = 40, 140
    mw, mh, gap = 130, 130, 20
    for i, (mood, color) in enumerate(moods):
        x = mx + (i % 5) * (mw + gap)
        y = my + (i // 5) * (mh + gap)
        d.rounded_rectangle([x, y, x + mw, y + mh], radius=16, fill=BG_SECONDARY, outline=color, width=2)
        d.ellipse([x + 35, y + 25, x + 35 + 60, y + 25 + 60], fill=color)
        draw_text(d, (x + 65, y + 55), "●", load_font(48), color, anchor="mm")
        draw_text(d, (x + mw // 2, y + 100), mood, load_font(16, bold=True), TEXT_PRIMARY, anchor="mm")

    # Coping widgets panel (right)
    px = 720
    d.rounded_rectangle([px, 140, W - 40, 340], radius=12, fill=BG_SECONDARY, outline=BORDER, width=2)
    draw_text(d, (px + 20, 155), "Guided Coping Widgets", load_font(18, bold=True), TEXT_SECONDARY)
    widgets = [("BREATHING", "4-4-4-4 guided breathing"), ("ANXIETY", "5-4-3-2-1 grounding"), ("STRESS", "Progressive muscle relax"), ("ANGER", "10-sec cool-down")]
    wy = 190
    for wlabel, wdesc in widgets:
        draw_text(d, (px + 20, wy), wlabel, load_font(14, bold=True), ACCENT)
        draw_text(d, (px + 20, wy + 22), wdesc, load_font(13), TEXT_SECONDARY)
        wy += 40

    # Neural assistant chat
    d.rounded_rectangle([px, 360, W - 40, H - 40], radius=12, fill=BG_SECONDARY, outline=BORDER, width=2)
    draw_text(d, (px + 20, 375), "Neural Assistant", load_font(16, bold=True), TEXT_SECONDARY)
    draw_text(d, (px + 20, 405), "I'm feeling stressed about exams.", load_font(14), WHITE)
    draw_text(d, (px + 20, 435), "Try the 5-4-3-2-1 grounding exercise to calm your nerves.", load_font(14), SKY_CYAN)
    draw_text(d, (px + 20, 465), "[WIDGET:SENSORY_GROUNDING] active", load_font(12), ZINC)

    return save_img(img, "08_mood_selection.png")

def exemplar_accounts():
    """Exemplar accounts comparison slide visual."""
    W, H = 1280, 720
    img = Image.new("RGB", (W, H), BG_DARK)
    d = ImageDraw.Draw(img)

    d.rectangle([0, 0, W, 70], fill=BG_SECONDARY)
    f_big = load_font(28, bold=True)
    draw_text(d, (40, 35), "Exemplar Accounts — Live Demo", f_big, TEXT_PRIMARY)

    # Two account cards
    accounts = [
        ("Aditya_4", "Aditya Saha", "aditya4.demo@neurosync.app", ACCENT),
        ("Aryan_11", "Aryan Rawat", "aryan11.demo@neurosync.app", SKY_CYAN),
    ]
    for i, (uid, name, email, color) in enumerate(accounts):
        x = 40 + i * 600
        d.rounded_rectangle([x, 120, x + 560, 400], radius=16, fill=BG_SECONDARY, outline=color, width=3)
        d.rounded_rectangle([x, 120, x + 560, 170], fill=color, radius=0.125)
        draw_text(d, (x + 30, 145), uid, load_font(24, bold=True), WHITE)
        draw_text(d, (x + 30, 190), name, load_font(20, bold=True), TEXT_PRIMARY)
        draw_text(d, (x + 30, 225), email, load_font(15), TEXT_SECONDARY)
        draw_text(d, (x + 30, 260), "Class 10  •  Age 16", load_font(15), ZINC)
        # stats
        stats = [("Focus Sessions", "28"), ("XP", "2,840" if i == 0 else "2,610"), ("Badges", "14"), ("Streak", "6 days")]
        sy = 300
        for s_label, s_val in stats:
            draw_text(d, (x + 30, sy), s_label, load_font(13), TEXT_SECONDARY)
            draw_text(d, (x + 200, sy), s_val, load_font(16, bold=True), color)
            sy += 30

    # Password note
    draw_text(d, (40, 440), "Password (both accounts): NeuroSyncDemo!2026", load_font(16, bold=True), AMBER)
    draw_text(d, (40, 470), "One-click sign-in via Auth UI — Exemplar Student Access (Demo) section", load_font(14), TEXT_SECONDARY)

    return save_img(img, "09_exemplar_accounts.png")

def security_hardening():
    """Security hardening visual."""
    W, H = 1280, 720
    img = Image.new("RGB", (W, H), BG_DARK)
    d = ImageDraw.Draw(img)

    d.rectangle([0, 0, W, 70], fill=BG_SECONDARY)
    f_big = load_font(28, bold=True)
    draw_text(d, (40, 35), "Platform Security Hardening", f_big, TEXT_PRIMARY)

    layers = [
        ("Row-Level Security", "Owner-only RLS on user tables, study_materials, focus_sessions", EMERALD),
        ("Rate Limiting", "Client + server sliding windows; HTTP 429 with Retry-After", SKY_CYAN),
        ("Input Validation", "23 banned extensions, MIME checking, HTML escaping", ACCENT),
        ("Server Authority", "RPC-verified XP, focus completion, badge awards", RED),
        ("CSP & Headers", "script-src 'self', X-Frame DENY, HSTS, nosniff", EMERALD),
        ("Cloudflare Deploy", "Wrangler + wrangler.jsonc, strict CSP", SKY_CYAN),
    ]
    ly = 130
    for label, desc, color in layers:
        d.rounded_rectangle([40, ly, W - 40, ly + 80], radius=10, fill=BG_SECONDARY, outline=BORDER, width=1)
        d.circle((70, ly + 40), 10, fill=color)
        draw_text(d, (100, ly + 20), label, load_font(17, bold=True), TEXT_PRIMARY)
        draw_text(d, (100, ly + 50), desc, load_font(14), TEXT_SECONDARY)
        ly += 95

    return save_img(img, "10_security_hardening.png")

# ── Generate all screenshots ────────────────────────────────────────────────
print("Generating mock screenshots...")
screenshots = {
    "dashboard": dash_focus_timer(),
    "library": study_library(),
    "reader": focus_pdf_reader(),
    "shield": focus_shield_banner(),
    "math": math_models(),
    "badges": badges_profile(),
    "social": social_chat(),
    "mood": mood_selection(),
    "exemplar": exemplar_accounts(),
    "security": security_hardening(),
}
print(f"Generated {len(screenshots)} screenshots.")

# ── Build PPTX ──────────────────────────────────────────────────────────────
prs = Presentation()
prs.slide_width = Inches(13.333)
prs.slide_height = Inches(7.5)

BLANK = prs.slide_layouts[6]

def add_slide():
    return prs.slides.add_slide(BLANK)

def add_bg(slide, color=BG_DARK):
    slide.background.fill.solid()
    slide.background.fill.fore_color.rgb = color

def add_rect(slide, x, y, w, h, color, line_color=None, line_w=None, round_=False, radius=0.1):
    shp = slide.shapes.add_shape(
        MSO_SHAPE.ROUNDED_RECTANGLE if round_ else MSO_SHAPE.RECTANGLE,
        Inches(x), Inches(y), Inches(w), Inches(h)
    )
    if round_:
        try:
            shp.adjustments[0] = radius
        except Exception:
            pass
    shp.fill.solid()
    shp.fill.fore_color.rgb = color
    if line_color:
        shp.line.color.rgb = line_color
        shp.line.width = Pt(line_w or 1)
    else:
        shp.line.fill.background()
    shp.shadow.inherit = False
    return shp

def add_text(slide, x, y, w, h, text, size, color=TEXT_PRIMARY, bold=False, align=PP_ALIGN.LEFT, font_name="Calibri", anchor=MSO_ANCHOR.TOP):
    tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.vertical_anchor = anchor
    lines = text.split("\n") if isinstance(text, str) else text
    for i, line in enumerate(lines):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.alignment = align
        r = p.add_run()
        r.text = line
        r.font.size = Pt(size)
        r.font.bold = bold
        r.font.color.rgb = color
        r.font.name = font_name
    return tb

def add_bullets(slide, x, y, w, h, items, size=16, color=TEXT_PRIMARY, accent=ACCENT, space_after=6):
    tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = tb.text_frame
    tf.word_wrap = True
    for i, item in enumerate(items):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.space_after = Pt(space_after)
        if isinstance(item, tuple):
            lead, rest = item
            r1 = p.add_run(); r1.text = "▪  " + lead
            r1.font.size = Pt(size); r1.font.bold = True; r1.font.color.rgb = accent; r1.font.name = "Calibri"
            r2 = p.add_run(); r2.text = rest
            r2.font.size = Pt(size); r2.font.color.rgb = color; r2.font.name = "Calibri"
        else:
            r = p.add_run(); r.text = "▪  " + item
            r.font.size = Pt(size); r.font.color.rgb = color; r.font.name = "Calibri"
    return tb

def add_pic(slide, path, x, y, w=None, h=None):
    kwargs = {}
    if w: kwargs['width'] = Inches(w)
    if h: kwargs['height'] = Inches(h)
    return slide.shapes.add_picture(path, Inches(x), Inches(y), **kwargs)

def header(slide, title, subtitle=None):
    add_rect(slide, 0, 0, 13.333, 1.1, BG_SECONDARY)
    add_text(slide, 0.5, 0.15, 11, 0.5, title, 30, bold=True, color=TEXT_PRIMARY)
    if subtitle:
        add_text(slide, 0.5, 0.65, 12, 0.4, subtitle, 14, color=TEXT_SECONDARY)
    # accent underline
    add_rect(slide, 0.5, 1.05, 2.0, 0.06, ACCENT)

# ════════════════════════════════════════════════════════════════════════════
# Slide 1 — Title
# ════════════════════════════════════════════════════════════════════════════
s = add_slide(); add_bg(s)
add_rect(s, 0, 0, 13.333, 7.5, BG_DARK)
add_rect(s, 0, 0, 13.333, 0.15, ACCENT)
add_text(s, 0.9, 1.6, 11.5, 1.2, "NeuroSync", 72, bold=True, color=TEXT_PRIMARY)
add_text(s, 0.9, 2.8, 11.5, 0.6, "Complete End-to-End Platform Architecture & Master Plan", 24, color=SKY_CYAN)
add_text(s, 0.9, 3.6, 11.5, 0.5, "Study Vault • Focus Shield • Mathematical Modelling • Gamification • Social Cloud", 16, color=TEXT_SECONDARY)
add_rect(s, 0.9, 4.6, 2.5, 0.05, ACCENT)
add_text(s, 0.9, 5.2, 11, 0.4, "Exemplar Demo Accounts: Aditya_4  •  Aryan_11", 18, bold=True, color=AMBER)
add_text(s, 0.9, 5.7, 11, 0.4, "Password: NeuroSyncDemo!2026", 14, color=TEXT_SECONDARY)
add_text(s, 0.9, 6.6, 11, 0.4, "Built with Vanilla JS • Tailwind CSS • Supabase • Cloudflare Workers", 14, color=ZINC)

# ════════════════════════════════════════════════════════════════════════════
# Slide 2 — Overview & Tech Stack
# ════════════════════════════════════════════════════════════════════════════
s = add_slide(); add_bg(s); header(s, "Platform Overview & Tech Stack", "19 features across study, focus, social, gamification, and security")
add_bullets(s, 0.7, 1.5, 6.2, 5.5, [
    ("Study Vault", "Multi-format resources (PDF, Quiz, Flashcards, Sheet, Video) with per-user progress tracking"),
    ("Focus Timer & Reader", "25-min Pomodoro engine, full-screen PDF reader, floating timer pill, ambient soundscapes"),
    ("Focus Shield", "Server-enforced chat/notification blocking during focus sessions with shared goals"),
    ("Mathematical Modelling", "10-slide engine: trend analysis, entropy, Poisson, Ebbinghaus, burnout, circular stats, challenge win"),
    ("Gamification", "108 badges, 7 avatar levels, server-verified XP economy, challenge trophies"),
    ("Social Network", "Friends, P2P chat, challenges, leaderboards, real-time Realtime subscriptions"),
    ("Security", "RLS, rate limiting, input validation, CSP, Cloudflare Workers deployment"),
], size=15)
add_rect(s, 7.2, 1.5, 5.5, 5.5, BG_SECONDARY, line_color=ACCENT, line_w=1, round_=True, radius=0.05)
add_text(s, 7.6, 1.8, 4.8, 0.4, "TECH STACK", 16, bold=True, color=ACCENT)
stack = [
    ("Frontend", "Vanilla ES6+ JS, HTML5, Tailwind CSS"),
    ("Backend", "Supabase (PostgreSQL, RLS, Auth, Storage, Realtime, Edge Functions)"),
    ("Build", "Node.js + esbuild + Tailwind CLI"),
    ("Hosting", "Cloudflare Workers (wrangler.jsonc)"),
    ("AI", "Gemini multimodal Edge Function"),
    ("Auth", "Email + Google OAuth, route guards"),
]
yy = 2.3
for label, val in stack:
    add_text(s, 7.6, yy, 2.0, 0.3, label, 13, bold=True, color=SKY_CYAN)
    add_text(s, 9.6, yy, 2.9, 0.3, val, 13, color=TEXT_SECONDARY)
    yy += 0.55

# ════════════════════════════════════════════════════════════════════════════
# Slide 3 — Feature 1: Vault Versatility
# ════════════════════════════════════════════════════════════════════════════
s = add_slide(); add_bg(s); header(s, "Feature 1 — Vault Versatility", "Multi-format resources & active study tools — Demo: Aryan_11 (Class 10)")
add_pic(s, screenshots["library"], 0.5, 1.5, w=6.6)
add_rect(s, 7.3, 1.5, 5.5, 5.6, BG_SECONDARY, line_color=ACCENT, line_w=1, round_=True, radius=0.05)
add_text(s, 7.7, 1.8, 4.8, 0.4, "KEY CAPABILITIES", 16, bold=True, color=ACCENT)
add_bullets(s, 7.7, 2.3, 4.8, 4.6, [
    ("Multi-format", "PDF, Quiz, Flashcards, Sheet, Video with interactive_payload (JSONB)"),
    ("Filter chips", "ALL / PDFS / QUIZZES / FLASHCARDS / BOOKMARKED / REVISED"),
    ("AI Quick Preview", "Modal with ai_summary, tags, difficulty, estimated_minutes"),
    ("Quiz Runner", "Timed MCQ with instant feedback, explanations, score"),
    ("Flashcard Player", "Keyboard-accessible flip deck (ESC, Space, Arrows)"),
    ("Progress Tracking", "user_material_progress: bookmarked, revised, last_quiz_score"),
    ("Focus Deep-Link", "Launch dashboard focus timer from any Vault resource"),
], size=12.5)

# ════════════════════════════════════════════════════════════════════════════
# Slide 4 — Feature 2: Focus PDF Reader
# ════════════════════════════════════════════════════════════════════════════
s = add_slide(); add_bg(s); header(s, "Feature 2 — In-Vault Focus PDF Reader", "Distraction-free full-screen reading — Demo: Aryan_11")
add_pic(s, screenshots["reader"], 0.5, 1.5, w=7.2)
add_rect(s, 7.9, 1.5, 4.9, 5.6, BG_SECONDARY, line_color=ACCENT, line_w=1, round_=True, radius=0.05)
add_text(s, 8.3, 1.8, 4.2, 0.4, "KEY CAPABILITIES", 16, bold=True, color=ACCENT)
add_bullets(s, 8.3, 2.3, 4.2, 4.6, [
    ("Safe embed", "URL validation via normalizeSupabaseStorageUrl + isSafeSupabaseUrl"),
    ("Full-screen overlay", "#vault-focus-reader with NEW TAB, MARK REVISED, close"),
    ("Draggable timer pill", "localStorage position, clamped in viewport (12px pad)"),
    ("Auto-collapse", "Settings pop-out collapses after 30s inactivity"),
    ("XP sync", "Starts/pauses/completes focus_sessions, awards 1 XP/min"),
    ("Focus Shield", "Live sync with user_focus_status during reading"),
], size=12)

# ════════════════════════════════════════════════════════════════════════════
# Slide 5 — Feature 3: Focus Shield
# ════════════════════════════════════════════════════════════════════════════
s = add_slide(); add_bg(s); header(s, "Feature 3 — Focus Shield & Shared Focus Goal", "Blocks chat/notifications during focus — Demo: Aditya_4")
add_pic(s, screenshots["shield"], 0.5, 1.5, w=7.6)
add_rect(s, 8.3, 1.5, 4.5, 5.6, BG_SECONDARY, line_color=RED, line_w=1, round_=True, radius=0.05)
add_text(s, 8.7, 1.8, 3.8, 0.4, "CONFIRMED RULES", 16, bold=True, color=RED)
add_bullets(s, 8.7, 2.3, 3.8, 4.6, [
    ("Mandatory goal", "1–120 char goal to start a focus session"),
    ("Explicit warning", "Friend warned before shield starts"),
    ("Always-on", "No opt-out; pause locks chat (24h stale cap)"),
    ("Server enforcement", "BEFORE INSERT triggers on chat_messages + notifications"),
    ("RPC completion", "complete_focus_session() clears status atomically"),
    ("Live UI", "Focus • HH:MM pills, shield banner, composer locked"),
], size=11.5)

# ════════════════════════════════════════════════════════════════════════════
# Slide 6 — Feature 4: Server Clock
# ════════════════════════════════════════════════════════════════════════════
s = add_slide(); add_bg(s); header(s, "Feature 4 — Authoritative Server Clock Sync", "Prevents skewed client clocks from breaking focus timing")
add_bullets(s, 0.7, 1.6, 6.5, 5.0, [
    ("Database RPC", "get_server_time() returns SELECT now() (TIMESTAMPTZ)"),
    ("Round-trip compensation", "+ (t1 - t0) / 2 midpoint adjustment"),
    ("Fallback", "Same-origin HTTP Date headers if RPC unavailable"),
    ("Re-sync", "Every 5 minutes + on visibilitychange (sleep/wake)"),
    ("Shared monotonic", "Advances via performance.now()"),
    ("Consumers", "focus.js, social.js, vault-focus-reader.js"),
], size=15)
add_rect(s, 7.4, 1.6, 5.3, 5.0, BG_SECONDARY, line_color=SKY_CYAN, line_w=1, round_=True, radius=0.05)
add_text(s, 7.8, 1.9, 4.5, 0.4, "CLOCK SYNC FLOW", 16, bold=True, color=SKY_CYAN)
flow = [
    "Client requests get_server_time()",
    "Supabase returns now() with timestamp",
    "Client applies midpoint compensation",
    "performance.now() advances clock",
    "Re-sync every 5 min / wake",
    "All features read getServerNowMs()",
]
yy = 2.4
for step in flow:
    add_text(s, 7.8, yy, 4.5, 0.3, "▸ " + step, 13, color=TEXT_PRIMARY)
    yy += 0.55

# ════════════════════════════════════════════════════════════════════════════
# Slide 7 — Feature 5: Vault Seeding
# ════════════════════════════════════════════════════════════════════════════
s = add_slide(); add_bg(s); header(s, "Feature 5 — Full-Curriculum Study Vault Seeding", "Classes 9–12 — 1,085 approved CBSE/NCERT PDFs")
rows = [("Class", "Storage Root", "Approved Records", "Folders")]
data = [
    ("Class 9", "9th/", "176", "9 folders"),
    ("Class 10", "10th/", "207", "9 folders"),
    ("Class 11", "11th/", "346", "9 folders"),
    ("Class 12", "12th/", "356", "9 folders"),
    ("Total", "study-materials", "1,085 PDFs", "Complete"),
]
tw = 5.6
col_x = [0.7, 3.2, 4.9, 6.9]
col_w = [1.6, 1.7, 1.9, 1.6]
# header
for i, htext in enumerate(rows[0]):
    add_rect(s, col_x[i], 1.5, col_w[i], 0.4, BG_SECONDARY, line_color=ACCENT, line_w=1)
    add_text(s, col_x[i] + 0.1, 1.55, col_w[i] - 0.2, 0.3, htext, 13, bold=True, color=ACCENT)
yy = 1.95
for row in data:
    for i, cell in enumerate(row):
        add_rect(s, col_x[i], yy, col_w[i], 0.5, BG_SECONDARY, line_color=BORDER, line_w=0.5)
        add_text(s, col_x[i] + 0.1, yy + 0.08, col_w[i] - 0.2, 0.35, cell, 13, color=TEXT_PRIMARY, bold=(i == 0))
    yy += 0.58
add_rect(s, 0.7, yy + 0.1, 6.0, 0.4, BG_SECONDARY, line_color=EMERALD, line_w=1)
add_text(s, 0.8, yy + 0.18, 5.8, 0.3, "9 folders per class: Notes, Formula Sheets, Practice Paper, PYQ's, NCERT Exemplar & HOTS, Case Study, Mind Maps, Syllabus Blueprint, Practicals", 12, color=TEXT_SECONDARY)
add_rect(s, 7.2, 1.5, 5.5, 5.6, BG_SECONDARY, line_color=EMERALD, line_w=1, round_=True, radius=0.05)
add_text(s, 7.6, 1.8, 4.8, 0.4, "SEEDING SCRIPTS", 16, bold=True, color=EMERALD)
add_bullets(s, 7.6, 2.3, 4.8, 4.6, [
    ("seed_vault_materials.py", "33 Class 10 PDFs + 704 vector PDF guides"),
    ("seed_extra_vault_materials.py", "288 additional high-yield PDFs"),
    ("seed_interactive_vault.py", "11 CBSE/NCERT quizzes & flashcard decks"),
    ("cleanup_legacy_vault.sql", "Removes orphaned legacy rows"),
    ("init_storage_folders.js", "Updated to study-materials / 9th–12th/ paths"),
    ("sync_local_library.js", "Reconciled 28 pre-existing Storage PDFs"),
], size=12)

# ════════════════════════════════════════════════════════════════════════════
# Slide 8 — Feature 6: Gemini Review
# ════════════════════════════════════════════════════════════════════════════
s = add_slide(); add_bg(s); header(s, "Feature 6 — Gemini 3-Way Hybrid PDF Review", "Admin-only automated moderation gate")
add_bullets(s, 0.7, 1.6, 6.5, 5.2, [
    ("Student upload", "Pre-validates %PDF- header, size ≤10 MB, schema, target folder"),
    ("review-material Edge Function", "Gemini multimodal evaluation: accuracy, safety, readability, misinformation"),
    ("PASS (confidence ≥85)", "Auto-publish to Vault, +10 XP, notify student"),
    ("NEEDS_REVIEW (50–84)", "Hold as pending with AI report for Admin verification"),
    ("DECLINE (<50)", "Reject, delete temp PDF, notify with reason"),
    ("Admin workspace", "Split-screen: iframe PDF + Gemini Audit Card + approve/decline"),
    ("Admin-only lock", "is_admin() / service_role restriction on moderation"),
], size=14)
add_rect(s, 7.4, 1.6, 5.3, 5.2, BG_SECONDARY, line_color=AMBER, line_w=1, round_=True, radius=0.05)
add_text(s, 7.8, 1.9, 4.5, 0.4, "3-WAY VERDICT", 16, bold=True, color=AMBER)
verdicts = [
    ("PUBLISHED", "+10 XP", EMERALD),
    ("QUEUED", "Pending review", AMBER),
    ("DECLINED", "Rejected with reason", RED),
]
yy = 2.5
for v, sub, c in verdicts:
    add_rect(s, 7.8, yy, 4.5, 0.75, BG_DARK, line_color=c, line_w=1, round_=True, radius=0.15)
    add_text(s, 8.0, yy + 0.1, 2.0, 0.3, v, 14, bold=True, color=c)
    add_text(s, 8.0, yy + 0.42, 2.2, 0.3, sub, 12, color=TEXT_SECONDARY)
    yy += 0.95

# ════════════════════════════════════════════════════════════════════════════
# Slide 9 — Feature 7-8: Badge Fix + RBVP Math Lab
# ════════════════════════════════════════════════════════════════════════════
s = add_slide(); add_bg(s); header(s, "Features 7–8 — Badge Fix & RBVP Math Lab", "Deduplication + ephemeral sandbox dashboard")
add_rect(s, 0.7, 1.5, 6.0, 2.6, BG_SECONDARY, line_color=EMERALD, line_w=1, round_=True, radius=0.05)
add_text(s, 1.1, 1.7, 5.2, 0.4, "Feature 7 — Badge Deduplication Fix", 16, bold=True, color=EMERALD)
add_bullets(s, 1.1, 2.2, 5.2, 1.8, [
    ("Server-confirmed only", "showBadgeNotification() fires only for newly inserted badges"),
    ("Multi-layer dedup", "inFlightBadgeChecks, earnedBadgeCache, notifiedBadgeTypes"),
    ("Scoped triggers", "viewMaterial/downloadMaterial award specific badges only"),
], size=12.5)
add_rect(s, 0.7, 4.3, 6.0, 2.7, BG_SECONDARY, line_color=SKY_CYAN, line_w=1, round_=True, radius=0.05)
add_text(s, 1.1, 4.5, 5.2, 0.4, "Feature 8 — RBVP Alignment & Math Lab", 16, bold=True, color=SKY_CYAN)
add_bullets(s, 1.1, 5.0, 5.2, 1.9, [
    ("Zero persistence", "dashboard-lab: in-memory labState, no localStorage/Supabase writes"),
    ("30-day demo data", "Synthetic focus, mood, vault, site-access, challenge data"),
    ("Simulate session", "Append completed session, recalculate XP/levels/charts"),
    ("RBVP 2026–27", "Mathematical Modelling & Computational Thinking sub-theme"),
], size=12.5)
add_rect(s, 7.0, 1.5, 5.6, 5.5, BG_SECONDARY, line_color=ACCENT, line_w=1, round_=True, radius=0.05)
add_text(s, 7.4, 1.8, 4.8, 0.4, "MATH LAB CONTROLS", 16, bold=True, color=ACCENT)
controls = [
    "Load 30-Day Demo Data",
    "Simulate Complete Session",
    "+ Log Site Visit (Poisson model)",
    "Add Sample Study Topic",
    "#lab-mood-modal check-in",
    "Reset Tab State",
]
yy = 2.3
for c in controls:
    add_text(s, 7.4, yy, 4.8, 0.3, "▸ " + c, 13, color=TEXT_PRIMARY)
    yy += 0.55

# ════════════════════════════════════════════════════════════════════════════
# Slide 10 — Feature 9: Math Modelling Engine
# ════════════════════════════════════════════════════════════════════════════
s = add_slide(); add_bg(s); header(s, "Feature 9 — 10-Slide Mathematical Modelling Engine", "Pure client-side, zero-dependency SVG charts — Demo: Aryan_11")
add_pic(s, screenshots["math"], 0.5, 1.5, w=7.4)
add_rect(s, 8.1, 1.5, 4.7, 5.6, BG_SECONDARY, line_color=ACCENT, line_w=1, round_=True, radius=0.05)
add_text(s, 8.5, 1.8, 4.0, 0.4, "THE 10 SLIDES", 16, bold=True, color=ACCENT)
slides9 = [
    ("01 Trend+Error", "SMA + OLS regression"),
    ("02 3-Way Ratio", "Session quality split"),
    ("03 Vault Entropy", "Shannon entropy H_norm"),
    ("04 Access Model", "Poisson visit process"),
    ("05 Attention Sim", "Fatigue curve E(t)"),
    ("06 Mood 2D", "Valence-Arousal plane"),
    ("07 Memory Decay", "Ebbinghaus forgetting curve"),
    ("08 Burnout Risk", "Logistic sigmoid P(z)"),
    ("09 Golden Hour", "Circular peak hour θ"),
    ("10 Challenge Win", "Normal CDF P(Win)"),
]
yy = 2.3
for label, desc in slides9:
    add_text(s, 8.5, yy, 2.2, 0.3, label, 12, bold=True, color=SKY_CYAN)
    add_text(s, 10.7, yy, 2.0, 0.3, desc, 11, color=TEXT_SECONDARY)
    yy += 0.34

# ════════════════════════════════════════════════════════════════════════════
# Slide 11 — Feature 10: Telemetry & Challenge
# ════════════════════════════════════════════════════════════════════════════
s = add_slide(); add_bg(s); header(s, "Feature 10 — Live Telemetry & Challenge Win Meter", "Site access logging + live win probability — Demo: Aditya_4 vs Aryan_11")
add_bullets(s, 0.7, 1.6, 6.5, 5.2, [
    ("site_access_logs table", "RLS-protected, authenticated users log own visits"),
    ("Navbar telemetry", "logSiteAccess() with 30-min sessionStorage cooldown"),
    ("Dashboard wiring", "Fetches materials, logs, focus sessions, moods, challenges"),
    ("WIN CHANCE badge", "Live percentage from computeChallengeWinModel"),
    ("Normal CDF model", "P(Win) = Φ(μΔ/σΔ) via Abramowitz-Stegun erf"),
    ("What-if sliders", "+1 Qualifying Session = +10 XP live simulation"),
    ("Sandbox skip", "dashboard-lab.html excluded from telemetry"),
], size=14)
add_rect(s, 7.4, 1.6, 5.3, 5.2, BG_SECONDARY, line_color=AMBER, line_w=1, round_=True, radius=0.05)
add_text(s, 7.8, 1.9, 4.5, 0.4, "CHALLENGE MODES", 16, bold=True, color=AMBER)
modes = [
    ("highest_focus_time", "3days / 1week / 2weeks / 1month"),
    ("most_focus_sessions", "Session count competition"),
    ("longest_single_session", "Single-session duration"),
    ("Filters", "0 / 25 / 30 / 45 / 60 min"),
    ("Scoring", "+10 pts per qualifying session"),
    ("Resolution", "+100 XP + challenge_win badge to winner"),
]
yy = 2.4
for m, sub in modes:
    add_text(s, 7.8, yy, 2.4, 0.3, m, 12, bold=True, color=SKY_CYAN)
    add_text(s, 10.2, yy, 2.4, 0.3, sub, 11, color=TEXT_SECONDARY)
    yy += 0.5

# ════════════════════════════════════════════════════════════════════════════
# Slide 12 — Feature 11: Exemplar Accounts
# ════════════════════════════════════════════════════════════════════════════
s = add_slide(); add_bg(s); header(s, "Feature 11 — Real Seeded Exemplar Accounts", "Aditya_4 & Aryan_11 — Class 10 demo accounts with 30-day history")
add_pic(s, screenshots["exemplar"], 0.5, 1.5, w=7.6)
add_rect(s, 8.3, 1.5, 4.5, 5.6, BG_SECONDARY, line_color=AMBER, line_w=1, round_=True, radius=0.05)
add_text(s, 8.7, 1.8, 3.8, 0.4, "ACCOUNT DETAILS", 16, bold=True, color=AMBER)
add_bullets(s, 8.7, 2.3, 3.8, 4.6, [
    ("Aditya_4", "Aditya Saha • aditya4.demo@neurosync.app"),
    ("Aryan_11", "Aryan Rawat • aryan11.demo@neurosync.app"),
    ("Class / Age", "Class 10, Age 16 (both)"),
    ("Password", "NeuroSyncDemo!2026 (both)"),
    ("Auth", "One-click sign-in via Supabase Auth"),
    ("Seeded scope", "auth.users, profiles, focus_sessions, mood_logs, rewards, site_access_logs, friendships, challenges, vault uploads"),
    ("Idempotent seed", "495-line SQL, safe re-execution"),
], size=11.5)

# ════════════════════════════════════════════════════════════════════════════
# Slide 13 — Features 12-13: Future + Landing/Auth
# ════════════════════════════════════════════════════════════════════════════
s = add_slide(); add_bg(s); header(s, "Features 12–13 — Future Extensions & Landing/Auth", "Planned math upgrades + authentication system")
add_rect(s, 0.7, 1.5, 6.0, 2.7, BG_SECONDARY, line_color=EMERALD, line_w=1, round_=True, radius=0.05)
add_text(s, 1.1, 1.7, 5.2, 0.4, "Feature 12 — Future Math Extensions", 16, bold=True, color=EMERALD)
add_bullets(s, 1.1, 2.2, 5.2, 1.9, [
    ("Focus Shield lift", "P(Complete|Shield ON) − P(Complete|Shield OFF)"),
    ("Markov mood matrix", "4×4 quadrant transitions before/after sessions"),
    ("Printable RBVP report", "Regression coeffs, R², entropy, T*, S_n, burnout, θ, win odds"),
], size=12.5)
add_rect(s, 0.7, 4.4, 6.0, 2.7, BG_SECONDARY, line_color=SKY_CYAN, line_w=1, round_=True, radius=0.05)
add_text(s, 1.1, 4.6, 5.2, 0.4, "Feature 13 — Landing, Auth, OAuth, Guards", 16, bold=True, color=SKY_CYAN)
add_bullets(s, 1.1, 5.1, 5.2, 1.9, [
    ("Dual layouts", "Guest vs authenticated homepage sections"),
    ("Google OAuth", "signInWithOAuth redirect to dashboard.html"),
    ("Password strength", "4-segment indicator (length, special, upper+digit)"),
    ("Route guards", "PUBLIC_PATHS, 3× getSession retry, 2500ms OAuth wait"),
    ("Admin guard", "profiles.role === 'Admin' enforcement"),
    ("UID generation", "6-char uppercase UIDs on new profiles"),
], size=12)
add_rect(s, 7.0, 1.5, 5.6, 5.6, BG_SECONDARY, line_color=ACCENT, line_w=1, round_=True, radius=0.05)
add_text(s, 7.4, 1.8, 4.8, 0.4, "AUTH PAGES", 16, bold=True, color=ACCENT)
auth_pages = [
    "index.html — Landing hub",
    "html/auth.html — Sign up / in / reset",
    "js/auth-guard.js — Student route guard",
    "js/admin-auth-guard.js — Admin route guard",
    "supabase/fix_google_oauth_signup.sql — UID + role triggers",
]
yy = 2.3
for p in auth_pages:
    add_text(s, 7.4, yy, 4.8, 0.3, "▸ " + p, 13, color=TEXT_PRIMARY)
    yy += 0.55

# ════════════════════════════════════════════════════════════════════════════
# Slide 14 — Feature 14: Focus Timer & Themes
# ════════════════════════════════════════════════════════════════════════════
s = add_slide(); add_bg(s); header(s, "Feature 14 — Core Focus Timer, Soundscapes, Themes", "Pomodoro engine + 10 CSS-variable theme presets")
add_pic(s, screenshots["dashboard"], 0.5, 1.5, w=6.6)
add_rect(s, 7.3, 1.5, 5.5, 5.6, BG_SECONDARY, line_color=ACCENT, line_w=1, round_=True, radius=0.05)
add_text(s, 7.7, 1.8, 4.8, 0.4, "TIMER & THEMES", 16, bold=True, color=ACCENT)
add_bullets(s, 7.7, 2.3, 4.8, 4.6, [
    ("Flip-clock Pomodoro", "Default 25 min, presets 15/25/30/45, custom 1–1440 min"),
    ("12 subjects", "Math, Physics, Chem, Bio, History, Geo, Econ, English, CS, Sociology, Psychology"),
    ("Zen & Fullscreen", "Container fullscreen, body.focus-mode, looping BG video"),
    ("Ambient soundscapes", "Rain, nature, white-noise; sound_sync badge on completion"),
    ("10 themes", "dark, light, crimson, emerald, cobalt, cyberpunk, amethyst, sakura, solarized, oled"),
    ("XP award", "1 XP/min capped 120/session, theme_switch badge"),
], size=12)

# ════════════════════════════════════════════════════════════════════════════
# Slide 15 — Feature 15: Mood & Neural Assistant
# ════════════════════════════════════════════════════════════════════════════
s = add_slide(); add_bg(s); header(s, "Feature 15 — Mood Selection, Coping Widgets & Neural Assistant", "19 mood nodes + 4 coping widgets + Gemini AI edge companion")
add_pic(s, screenshots["mood"], 0.5, 1.5, w=7.4)
add_rect(s, 8.1, 1.5, 4.7, 5.6, BG_SECONDARY, line_color=EMERALD, line_w=1, round_=True, radius=0.05)
add_text(s, 8.5, 1.8, 4.0, 0.4, "COPING WIDGETS", 16, bold=True, color=EMERALD)
widgets15 = [
    ("BREATHING", "4 cycles × 4000 ms, breath_1/10/pro badges"),
    ("ANXIETY", "5-4-3-2-1 sensory grounding, coping_anxiety"),
    ("STRESS", "6-phase × 5s PMR, coping_stress"),
    ("ANGER", "10-second cool-down, coping_anger"),
    ("Neural AI", "Gemini 3.5-flash-lite, 20-turn history, 1000-char limit"),
    ("Fallback", "buildLocalNeuralReply() deterministic replies"),
]
yy = 2.3
for wlabel, wdesc in widgets15:
    add_text(s, 8.5, yy, 2.0, 0.3, wlabel, 12, bold=True, color=SKY_CYAN)
    add_text(s, 10.5, yy, 2.2, 0.3, wdesc, 11, color=TEXT_SECONDARY)
    yy += 0.62

# ════════════════════════════════════════════════════════════════════════════
# Slide 16 — Feature 16: Social Network
# ════════════════════════════════════════════════════════════════════════════
s = add_slide(); add_bg(s); header(s, "Feature 16 — Social Network: Friends, Chat, Challenges, Leaderboards", "Real-time P2P chat + focus challenges — Demo: Aditya_4 vs Aryan_11")
add_pic(s, screenshots["social"], 0.5, 1.5, w=7.6)
add_rect(s, 8.3, 1.5, 4.5, 5.6, BG_SECONDARY, line_color=SKY_CYAN, line_w=1, round_=True, radius=0.05)
add_text(s, 8.7, 1.8, 3.8, 0.4, "SOCIAL FEATURES", 16, bold=True, color=SKY_CYAN)
add_bullets(s, 8.7, 2.3, 3.8, 4.6, [
    ("User discovery", "searchUsers against public_profiles, max 5 results"),
    ("Friend lifecycle", "send/accept/reject/unfriend via RPCs"),
    ("P2P chat", "50 msg/pages, read locks, immutability trigger"),
    ("Attachments", "chat-attachments bucket, ≤5 MB, image/PDF"),
    ("Challenges", "3 modes × 4 durations × 6 session filters"),
    ("Leaderboard", "Top 10 cached 60s TTL from rewards"),
    ("Realtime", "postgres_changes on social, chat, focus_status"),
], size=11.5)

# ════════════════════════════════════════════════════════════════════════════
# Slide 17 — Feature 17: Gamification
# ════════════════════════════════════════════════════════════════════════════
s = add_slide(); add_bg(s); header(s, "Feature 17 — Gamification Engine: 108 Badges & 7 Levels", "Server-verified XP economy — Demo: Aditya_4 profile")
add_pic(s, screenshots["badges"], 0.5, 1.5, w=7.2)
add_rect(s, 7.9, 1.5, 4.9, 5.6, BG_SECONDARY, line_color=EMERALD, line_w=1, round_=True, radius=0.05)
add_text(s, 8.3, 1.8, 4.2, 0.4, "XP ECONOMY", 16, bold=True, color=EMERALD)
add_bullets(s, 8.3, 2.3, 4.2, 4.6, [
    ("mood", "+2 XP, limit 3/300s"),
    ("feedback", "+1 XP, limit 3/3600s"),
    ("focus", "1–120 XP (1 XP/min from completed sessions)"),
    ("admin_award_points", "1–200 XP (teacher/admin only)"),
    ("challenge win", "+100 XP"),
    ("Levels (7)", "0 / 50 / 150 / 350 / 600 / 1000 / 1500+"),
    ("Badges (108)", "Core focus, streaks, subjects, coping, hybrid, challenge_win_<id>"),
    ("Edge-verified", "Client INSERT denied; award-badge via service_role"),
], size=11)

# ════════════════════════════════════════════════════════════════════════════
# Slide 18 — Feature 18: Feedback, Staff, About
# ════════════════════════════════════════════════════════════════════════════
s = add_slide(); add_bg(s); header(s, "Feature 18 — Feedback, Likes/Comments, Staff Portals & About", "Community engagement + admin/teacher tooling")
add_bullets(s, 0.7, 1.6, 6.5, 5.2, [
    ("Feedback", "1–5 star, category, subject 3–200 chars, message 10–5000 chars, +1 XP"),
    ("Likes", "toggleLike/getLikeCount/hasLiked on public.likes (unique post+user)"),
    ("Comments", "add/get/delete validated by SCHEMAS.COMMENT"),
    ("Admin Login", "Rate-limited, role === 'Admin' verification"),
    ("Admin Hub", "DB latency, user count, feedback moderation, vault review"),
    ("Feedback Admin", "Filter pending/reviewed/resolved, 2-click deletion"),
    ("Teacher Dashboard", "Material count, student count, admin-only moderation notice"),
    ("About Page", "The Collective team from KV OEF Kanpur, live sys-time"),
], size=13)
add_rect(s, 7.4, 1.6, 5.3, 5.2, BG_SECONDARY, line_color=AMBER, line_w=1, round_=True, radius=0.05)
add_text(s, 7.8, 1.9, 4.5, 0.4, "STAFF PAGES", 16, bold=True, color=AMBER)
staff = [
    "html/admin-login.html",
    "html/admin.html (Admin Hub)",
    "html/admin-dashboard.html (Vault Review)",
    "html/feedback-admin.html",
    "html/teacher-dashboard.html",
    "html/about.html",
]
yy = 2.4
for p in staff:
    add_text(s, 7.8, yy, 4.5, 0.3, "▸ " + p, 13, color=TEXT_PRIMARY)
    yy += 0.55

# ════════════════════════════════════════════════════════════════════════════
# Slide 19 — Feature 19: Security & Cloudflare
# ════════════════════════════════════════════════════════════════════════════
s = add_slide(); add_bg(s); header(s, "Feature 19 — Security Hardening, Rate Limiting & Cloudflare", "Multi-layer defense — Demo: security architecture")
add_pic(s, screenshots["security"], 0.5, 1.5, w=7.4)
add_rect(s, 8.1, 1.5, 4.7, 5.6, BG_SECONDARY, line_color=RED, line_w=1, round_=True, radius=0.05)
add_text(s, 8.5, 1.8, 4.0, 0.4, "SECURITY LAYERS", 16, bold=True, color=RED)
add_bullets(s, 8.5, 2.3, 4.0, 4.6, [
    ("RLS helpers", "is_admin(), is_teacher_or_admin(), protect_profile_role()"),
    ("Server triggers", "protect_focus_session_completion blocks spoofing"),
    ("URL pinning", "Supabase host + googleusercontent.com only"),
    ("Client limiter", "ns_rl_ sliding windows: AUTH 5/15m, AUTHENTICATED 20/60s"),
    ("Server limiter", "rate_limits table, HTTP 429 + Retry-After"),
    ("Input validation", "23 banned extensions, MIME-to-extension, escapeHtml()"),
    ("CSP", "script-src 'self', frame-ancestors 'none', HSTS preload"),
    ("Cloudflare", "wrangler.jsonc, dist/ deploy, esbuild bundling"),
], size=11)

# ════════════════════════════════════════════════════════════════════════════
# Slide 20 — Deployment Checklist
# ════════════════════════════════════════════════════════════════════════════
s = add_slide(); add_bg(s); header(s, "Deployment & Activation Checklist", "Section 21 — Steps to deploy to live Supabase + Cloudflare")
steps = [
    ("1", "Apply core SQL migrations", "create_social_system.sql, rewards_and_badges.sql, admin_rls.sql, fix_google_oauth_signup.sql, rate_limits.sql, chat_attachments_rls.sql, production_security_hardening.sql, security_hardening_v2.sql"),
    ("2", "Apply vault/telemetry migrations", "focus_shield.sql, vault_review_system.sql, vault_versatility.sql, site_access_logs.sql, public_platform_stats.sql, (optional) cleanup_legacy_vault.sql"),
    ("3", "Seed exemplar accounts", "Run seed_exemplar_users.sql → Aditya_4 & Aryan_11 with 30-day history"),
    ("4", "Deploy Edge Functions", "GEMINI_API_KEY secret, deploy review-material, award-badge, chat, rate-limit-check"),
    ("5", "Seed interactive modules", "python scripts/seed_interactive_vault.py --dry-run, then with SUPABASE_SERVICE_ROLE_KEY"),
    ("6", "Rebuild & verify", "node --check on JS modules, npm run build, wrangler deploy"),
]
yy = 1.5
for num, title, desc in steps:
    drect = add_rect(s, 0.7, yy, 0.5, 0.5, ACCENT, round_=True, radius=0.5)
    add_text(s, 0.7, yy + 0.08, 0.5, 0.35, num, 16, bold=True, color=WHITE, align=PP_ALIGN.CENTER)
    add_text(s, 1.4, yy, 4.5, 0.3, title, 15, bold=True, color=TEXT_PRIMARY)
    add_text(s, 1.4, yy + 0.32, 11.2, 0.5, desc, 11, color=TEXT_SECONDARY)
    yy += 0.95

# ════════════════════════════════════════════════════════════════════════════
# Slide 21 — Conclusion
# ════════════════════════════════════════════════════════════════════════════
s = add_slide(); add_bg(s)
add_rect(s, 0, 0, 13.333, 7.5, BG_DARK)
add_rect(s, 0, 0, 13.333, 0.15, ACCENT)
add_text(s, 0.9, 1.6, 11.5, 1.0, "NeuroSync — Platform Complete", 48, bold=True, color=TEXT_PRIMARY)
add_text(s, 0.9, 2.8, 11.5, 0.5, "19 features covering study, focus, social, gamification, math modelling, and security", 18, color=SKY_CYAN)
add_rect(s, 0.9, 3.6, 2.5, 0.05, ACCENT)
add_bullets(s, 0.9, 4.2, 11.5, 2.2, [
    ("Demo ready", "Aditya_4 & Aryan_11 exemplar accounts with 30-day seeded history"),
    ("Secure by design", "RLS, rate limiting, input validation, CSP, Cloudflare Workers"),
    ("Mathematically grounded", "10-slide modelling engine with zero-dependency SVG charts"),
    ("Production pipeline", "SQL migrations → Edge Functions → seeding → build → wrangler deploy"),
], size=16)
add_text(s, 0.9, 6.8, 11, 0.4, "Password: NeuroSyncDemo!2026  •  Login via Exemplar Student Access (Demo)", 14, color=AMBER, bold=True)

out = "NeuroSync_Platform_Presentation.pptx"
prs.save(out)
print(f"\nSaved presentation: {out}")
print(f"Slides: {len(prs.slides.__iter__.__self__._sldIdLst)}")