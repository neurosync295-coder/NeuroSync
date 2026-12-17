"""
NeuroSync Interactive Vault Seeder (Quizzes & Flashcard Decks)
----------------------------------------------------------------
Seeds structured interactive Chapter Quizzes and Active-Recall Flashcard Decks
across Classes 9, 10, 11, and 12 into `public.study_materials` after
`supabase/vault_versatility.sql` has been applied.

Usage:
  python scripts/seed_interactive_vault.py --dry-run
  $env:SUPABASE_SERVICE_ROLE_KEY = "<service_role_key>"
  python scripts/seed_interactive_vault.py
"""

import argparse
import os
from pathlib import Path
import re
import requests


def _load_local_env() -> None:
    env_path = Path(__file__).resolve().parent.parent / ".env"
    if not env_path.exists():
        return
    for raw_line in env_path.read_text(encoding="utf-8", errors="ignore").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


_load_local_env()

SUPABASE_URL = os.environ.get("SUPABASE_URL", "https://wpluzesjitwmklpwvqlv.supabase.co").rstrip("/")
SERVICE_ROLE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
ADMIN_USER_ID = os.environ.get("ADMIN_USER_ID", "05c09f85-3893-4932-aace-93c4ab29bf2c")
ADMIN_EMAIL = os.environ.get("ADMIN_EMAIL", "shivjisingh1259@gmail.com")

CLASS_FOLDER = {
    "Class 9": "9th",
    "Class 10": "10th",
    "Class 11": "11th",
    "Class 12": "12th",
}


def slugify(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", text.lower()).strip("_")


def q(prompt: str, options: list[str], answer: int, explanation: str) -> dict:
    return {
        "q": prompt,
        "options": options,
        "answer": answer,
        "explanation": explanation,
    }


def c(front: str, back: str, hint: str = "") -> dict:
    item = {"front": front, "back": back}
    if hint:
        item["hint"] = hint
    return item


INTERACTIVE_MODULES = [
    # --- CLASS 9 ---
    {
        "class_level": "Class 9",
        "subject": "Mathematics",
        "resource_type": "quiz",
        "title": "Number Systems & Polynomials Sprint Quiz",
        "difficulty": "core",
        "estimated_minutes": 8,
        "tags": ["ncert", "number-systems", "polynomials", "algebra"],
        "ai_summary": "5-question diagnostic covering irrational numbers, rationalization, remainder theorem, and algebraic identities.",
        "interactive_payload": {
            "questions": [
                q("Which of the following is an irrational number?", ["0.25", "sqrt(16)", "sqrt(7)", "22/7"], 2, "22/7 and 0.25 are rational, sqrt(16) = 4 is rational, while sqrt(7) is non-terminating non-repeating."),
                q("What is the degree of a non-zero constant polynomial?", ["0", "1", "Undefined", "2"], 0, "Any non-zero constant c can be written as c * x^0, so its degree is 0."),
                q("If x + 1 is a factor of x^3 + kx^2 - 2x + 4, what is k?", ["-5", "5", "-1", "3"], 0, "By Factor Theorem, p(-1) = -1 + k + 2 + 4 = 0 => k = -5."),
                q("Rationalizing factor of 1 / (sqrt(5) - 2) is:", ["sqrt(5) - 2", "sqrt(5) + 2", "2 - sqrt(5)", "sqrt(5)"], 1, "Multiply numerator and denominator by the conjugate (sqrt(5) + 2) so (a-b)(a+b) = 5 - 4 = 1."),
                q("If a + b + c = 0, then a^3 + b^3 + c^3 equals:", ["0", "3abc", "abc", "(a+b+c)^3"], 1, "Standard Class 9 identity: when a + b + c = 0, a^3 + b^3 + c^3 = 3abc."),
            ]
        },
    },
    {
        "class_level": "Class 9",
        "subject": "Science",
        "resource_type": "flashcards",
        "title": "Motion, Force & Gravitation Active Recall Deck",
        "difficulty": "core",
        "estimated_minutes": 7,
        "tags": ["physics", "motion", "laws-of-motion", "gravitation"],
        "ai_summary": "Essential kinematics equations, Newton's three laws, momentum conservation, and universal gravitation constants.",
        "interactive_payload": {
            "cards": [
                c("Three Equations of Uniformly Accelerated Motion", "v = u + at\ns = ut + 1/2 at^2\nv^2 - u^2 = 2as", "u = initial velocity, a = constant acceleration"),
                c("Newton's Second Law (Momentum Form)", "F = dp/dt = m(v - u)/t = ma\nSI Unit: Newton (kg*m/s^2)", "Rate of change of linear momentum"),
                c("Law of Conservation of Momentum", "m1*u1 + m2*u2 = m1*v1 + m2*v2 (when net external force = 0)", "Applies to collisions and gun recoil"),
                c("Universal Law of Gravitation", "F = G * m1 * m2 / r^2\nG = 6.674 x 10^-11 N*m^2/kg^2", "Inverse square law"),
                c("Weight on Moon vs Weight on Earth", "W_moon = (1/6) * W_earth (mass remains unchanged)", "g_moon is ~1/6 of g_earth"),
                c("Archimedes' Principle", "Upward buoyant force = Weight of fluid displaced by the body.", "Explains floating and lactometers"),
            ]
        },
    },
    # --- CLASS 10 ---
    {
        "class_level": "Class 10",
        "subject": "Mathematics",
        "resource_type": "quiz",
        "title": "Quadratic Equations & Trigonometry Board Drill",
        "difficulty": "core",
        "estimated_minutes": 10,
        "tags": ["cbse-board", "quadratic", "trigonometry", "identities"],
        "ai_summary": "High-yield Class 10 board MCQs on discriminant conditions, trigonometric ratios, and standard identities.",
        "interactive_payload": {
            "questions": [
                q("For what value of k does 2x^2 + kx + 3 = 0 have two equal real roots?", ["+/- 2*sqrt(6)", "+/- 6", "+/- sqrt(6)", "12"], 0, "Equal roots require D = b^2 - 4ac = 0 => k^2 - 24 = 0 => k = +/- 2*sqrt(6)."),
                q("Value of (sin^2 30° + cos^2 30°) - tan^2 45° is:", ["1", "0", "2", "-1"], 1, "sin^2 theta + cos^2 theta = 1 and tan 45° = 1, so 1 - 1 = 0."),
                q("If sec theta + tan theta = p, then sec theta - tan theta equals:", ["p", "-p", "1/p", "p^2"], 2, "Since sec^2 theta - tan^2 theta = 1, (sec + tan)(sec - tan) = 1 => sec - tan = 1/p."),
                q("The 10th term of the AP 2, 7, 12, ... is:", ["45", "47", "52", "42"], 1, "a = 2, d = 5. a_10 = 2 + (10 - 1)*5 = 47."),
                q("A tangent to a circle is always ___ to the radius at the point of contact.", ["Parallel", "Perpendicular", "Equal", "Inclined at 45°"], 1, "Theorem 10.1: Tangent at any point of a circle is perpendicular to the radius through the point of contact."),
            ]
        },
    },
    {
        "class_level": "Class 10",
        "subject": "Science",
        "resource_type": "flashcards",
        "title": "Light, Electricity & Carbon Compounds Deck",
        "difficulty": "core",
        "estimated_minutes": 8,
        "tags": ["optics", "electricity", "organic-chemistry", "ncert"],
        "ai_summary": "Formula and reaction recall deck for mirror/lens sign conventions, Ohm's law, Joule heating, and functional groups.",
        "interactive_payload": {
            "cards": [
                c("Mirror Formula & Magnification", "1/f = 1/v + 1/u\nm = h'/h = -v/u", "f is negative for concave mirror"),
                c("Lens Formula & Power", "1/f = 1/v - 1/u\nP = 1 / f(in metres) [Unit: Dioptre]", "Sign differs from mirror formula"),
                c("Ohm's Law & Resistance Factors", "V = I*R\nR = rho * (L / A)", "rho is resistivity (depends only on material & temperature)"),
                c("Joule's Law of Heating & Electric Power", "H = I^2 * R * t\nP = V*I = I^2*R = V^2/R", "Commercial unit: 1 kWh = 3.6 x 10^6 J"),
                c("Esterification vs Saponification", "Esterification: Acid + Alcohol -> Ester + Water (conc. H2SO4)\nSaponification: Ester + NaOH -> Alcohol + Soap salt", "Sweet-smelling esters"),
                c("Homologous Series Properties", "Successive members differ by -CH2- (14 u mass), share general formula and chemical properties.", "Alkanes: CnH2n+2"),
            ]
        },
    },
    {
        "class_level": "Class 10",
        "subject": "Social Science",
        "resource_type": "quiz",
        "title": "Nationalism in India & Federalism Quick Check",
        "difficulty": "foundation",
        "estimated_minutes": 6,
        "tags": ["history", "civics", "ncert", "board-prep"],
        "ai_summary": "Date, movement, and constitutional list verification quiz for Class 10 Social Science.",
        "interactive_payload": {
            "questions": [
                q("When did Mahatma Gandhi launch the Dandi Salt March?", ["March 1930", "April 1919", "August 1942", "January 1921"], 0, "Gandhi began the 240-mile Salt March from Sabarmati to Dandi on 12 March 1930."),
                q("Which Pact gave depressed classes reserved seats in provincial & central legislative councils?", ["Lucknow Pact", "Poona Pact (1932)", "Gandhi-Irwin Pact", "Lahore Resolution"], 1, "Signed in September 1932 between Mahatma Gandhi and Dr. B.R. Ambedkar."),
                q("Subjects like Defence, Foreign Affairs, and Banking fall under which list?", ["State List", "Concurrent List", "Union List", "Residuary List"], 2, "Subjects of national importance are in the Union List (only Parliament legislates)."),
                q("The 1929 Lahore Session of Congress presided by Jawaharlal Nehru demanded:", ["Home Rule", "Purna Swaraj", "Dominion Status", "Partition"], 1, "Purna Swaraj (Complete Independence) was formalized in December 1929, declaring 26 Jan 1930 as Independence Day."),
                q("Which soil type is ideal for growing cotton in the Deccan plateau?", ["Alluvial Soil", "Black (Regur) Soil", "Laterite Soil", "Arid Soil"], 1, "Black cotton soil (Regur) retains moisture well and is rich in calcium carbonate and magnesium."),
            ]
        },
    },
    # --- CLASS 11 ---
    {
        "class_level": "Class 11",
        "subject": "Physics",
        "resource_type": "quiz",
        "title": "Rotational Motion & Thermodynamics HOTS Quiz",
        "difficulty": "hots",
        "estimated_minutes": 10,
        "tags": ["mechanics", "torque", "moment-of-inertia", "thermodynamics"],
        "ai_summary": "Conceptual and formula-driven Class 11 Physics drill on moment of inertia, angular momentum, and Carnot efficiency.",
        "interactive_payload": {
            "questions": [
                q("Moment of inertia of a solid sphere of mass M and radius R about its diameter is:", ["(1/2)MR^2", "(2/5)MR^2", "(2/3)MR^2", "MR^2"], 1, "Solid sphere about diameter: (2/5)MR^2; hollow spherical shell is (2/3)MR^2."),
                q("If net external torque on a system is zero, what remains conserved?", ["Linear momentum", "Angular momentum", "Kinetic energy", "Angular acceleration"], 1, "tau_ext = dL/dt; when tau_ext = 0, angular momentum L is constant."),
                q("For an isothermal process of an ideal gas, which quantity stays constant?", ["Pressure", "Volume", "Internal Energy (U)", "Entropy"], 2, "Ideal gas internal energy U depends only on temperature T; isothermal means dT = 0 so dU = 0."),
                q("Carnot engine efficiency between 600 K and 300 K is:", ["25%", "50%", "75%", "33.3%"], 1, "eta = 1 - T_c/T_h = 1 - 300/600 = 0.5 = 50%."),
                q("Work done in an isochoric process is always:", ["nRT", "P*dV", "Zero", "Negative"], 2, "Isochoric means constant volume (dV = 0), so W = integral(P dV) = 0."),
            ]
        },
    },
    {
        "class_level": "Class 11",
        "subject": "Mathematics",
        "resource_type": "flashcards",
        "title": "Complex Numbers, Binomial & Conics Deck",
        "difficulty": "core",
        "estimated_minutes": 8,
        "tags": ["complex-numbers", "conic-sections", "limits", "jee-foundation"],
        "ai_summary": "Active-recall formula deck covering modulus/conjugate, binomial general term, parabola/ellipse parameters, and standard limits.",
        "interactive_payload": {
            "cards": [
                c("Modulus & Multiplicative Inverse of z = a + ib", "|z| = sqrt(a^2 + b^2)\nz^-1 = z_bar / |z|^2 = (a - ib) / (a^2 + b^2)", "Check z * z_bar = |z|^2"),
                c("General Term in (a + b)^n", "T_(r+1) = nCr * a^(n-r) * b^r", "Middle term depends on whether n is even or odd"),
                c("Standard Parabola y^2 = 4ax", "Focus: (a, 0) | Directrix: x = -a | Latus Rectum length: 4a", "Symmetric about x-axis"),
                c("Ellipse Eccentricity (x^2/a^2 + y^2/b^2 = 1, a > b)", "c^2 = a^2 - b^2, e = c/a < 1, Latus Rectum = 2b^2/a", "Foci at (+/- ae, 0)"),
                c("Standard Trigonometric & Exponential Limits", "lim(x->0) sin(x)/x = 1\nlim(x->0) (e^x - 1)/x = 1\nlim(x->0) (1+x)^(1/x) = e", "x must be in radians"),
            ]
        },
    },
    # --- CLASS 12 ---
    {
        "class_level": "Class 12",
        "subject": "Mathematics",
        "resource_type": "quiz",
        "title": "Integrals, Matrices & Probability Board Sprint",
        "difficulty": "hots",
        "estimated_minutes": 10,
        "tags": ["calculus", "matrices", "probability", "cbse-12"],
        "ai_summary": "Board-style Class 12 Mathematics quiz testing King's property, adjoint determinants, and Bayes/conditional probability.",
        "interactive_payload": {
            "questions": [
                q("If A is a square matrix of order 3 and |A| = 4, what is |adj A|?", ["4", "12", "16", "64"], 2, "For order n, |adj A| = |A|^(n-1). Here 4^(3-1) = 4^2 = 16."),
                q("Value of integral from -pi/2 to pi/2 of sin^7(x) dx is:", ["2", "1", "0", "pi"], 2, "sin^7(x) is an odd function on symmetric limits [-a, a], so the definite integral is 0."),
                q("Integral of e^x [f(x) + f'(x)] dx equals:", ["e^x f'(x) + C", "e^x f(x) + C", "e^x / f(x) + C", "f(x) + C"], 1, "Standard CBSE identity: d/dx [e^x f(x)] = e^x [f(x) + f'(x)]."),
                q("If P(A) = 0.4, P(B) = 0.5, and A, B are independent, find P(A and B):", ["0.9", "0.2", "0.1", "0.25"], 1, "For independent events, P(A ∩ B) = P(A) * P(B) = 0.4 * 0.5 = 0.2."),
                q("Order and degree of (d^2y/dx^2)^3 + (dy/dx)^4 + y = 0 are:", ["Order 2, Degree 3", "Order 3, Degree 2", "Order 2, Degree 4", "Order 1, Degree 4"], 0, "Highest derivative is d^2y/dx^2 (order 2), and its power is 3 (degree 3)."),
            ]
        },
    },
    {
        "class_level": "Class 12",
        "subject": "Physics",
        "resource_type": "flashcards",
        "title": "Electrostatics, EMI & Modern Physics Formula Deck",
        "difficulty": "core",
        "estimated_minutes": 9,
        "tags": ["electrostatics", "magnetism", "modern-physics", "derivations"],
        "ai_summary": "Key Class 12 Physics equations for Gauss's law, LCR resonance, photoelectric effect, and nuclear binding energy.",
        "interactive_payload": {
            "cards": [
                c("Gauss's Law in Electrostatics", "Phi = integral(E . dA) = q_enclosed / epsilon_0", "Depends only on enclosed charge, not shape"),
                c("Series LCR Resonance Condition", "X_L = X_C => omega_0 = 1 / sqrt(LC)\nImpedance Z = R (minimum), Current is maximum.", "Power factor cos(phi) = 1 at resonance"),
                c("Einstein's Photoelectric Equation", "K_max = h*nu - phi_0 = e * V_0", "phi_0 = h * nu_0 is work function; V_0 is stopping potential"),
                c("de Broglie Wavelength of Accelerated Electron", "lambda = h / sqrt(2*m*e*V) ≈ 12.27 / sqrt(V) Angstrom", "Useful for quick numericals"),
                c("Radioactive Decay Law & Half-Life", "N = N_0 * e^(-lambda*t)\nT_(1/2) = ln(2) / lambda ≈ 0.693 / lambda", "Mean life tau = 1 / lambda"),
            ]
        },
    },
    {
        "class_level": "Class 12",
        "subject": "Chemistry",
        "resource_type": "quiz",
        "title": "Electrochemistry, Kinetics & Coordination Quiz",
        "difficulty": "core",
        "estimated_minutes": 9,
        "tags": ["electrochemistry", "kinetics", "coordination", "cbse-12"],
        "ai_summary": "Tests Nernst equation, first-order half-life, and crystal field/IUPAC rules for Class 12 Chemistry.",
        "interactive_payload": {
            "questions": [
                q("At 298 K, the Nernst equation factor (2.303 RT / F) equals:", ["0.059 V", "0.0295 V", "1.10 V", "0.59 V"], 0, "2.303 * 8.314 * 298 / 96487 ≈ 0.0591 V."),
                q("For a first-order reaction, half-life t_(1/2) is:", ["Proportional to [R]_0", "Inversely proportional to [R]_0", "Independent of initial concentration [R]_0", "Equal to 1/k"], 2, "For first-order kinetics, t_(1/2) = 0.693 / k, completely independent of [R]_0."),
                q("Unit of rate constant k for a zero-order reaction is:", ["s^-1", "mol L^-1 s^-1", "L mol^-1 s^-1", "L^2 mol^-2 s^-1"], 1, "Rate = k[A]^0 = k, so k has the same unit as rate: mol L^-1 s^-1."),
                q("Which ligand is bidentate (chelating)?", ["NH3", "CN^-", "en (ethane-1,2-diamine)", "Cl^-"], 2, "Ethane-1,2-diamine (en) donates through two nitrogen atoms to form a stable chelate ring."),
                q("Lucas reagent (conc. HCl + anhydrous ZnCl2) gives immediate turbidity with:", ["Primary alcohols", "Secondary alcohols", "Tertiary alcohols", "Phenol"], 2, "Tertiary alcohols form stable carbocations immediately at room temperature."),
            ]
        },
    },
    {
        "class_level": "Class 12",
        "subject": "Computer Science",
        "resource_type": "flashcards",
        "title": "Python File Handling, Stack & SQL Recall Deck",
        "difficulty": "core",
        "estimated_minutes": 7,
        "tags": ["python", "sql", "stack", "cbse-cs"],
        "ai_summary": "Rapid recall for text/binary/CSV file modes, stack push/pop edge cases, and SQL aggregate/join rules.",
        "interactive_payload": {
            "cards": [
                c("Python Text vs Binary File Modes", "'r','w','a' = text | 'rb','wb','ab' = binary (pickle)\nUse 'with open(...) as f:' for auto-close.", "pickle.dump() / pickle.load() for binary"),
                c("CSV newline='' Pitfall on Windows", "open('data.csv', 'w', newline='') prevents blank extra rows between CSV records.", "Classic 1-mark CBSE question"),
                c("Stack Overflow vs Underflow", "Underflow: popping from empty stack (len(stack) == 0).\nLIFO: Last-In, First-Out.", "append() and pop() in Python list"),
                c("SQL WHERE vs HAVING", "WHERE filters individual rows BEFORE GROUP BY.\nHAVING filters grouped aggregates AFTER GROUP BY.", "Aggregate functions cannot go in WHERE"),
                c("SQL Equi-Join vs Natural Join", "Equi-Join keeps duplicate joining columns.\nNatural Join merges common columns into one.", "Degree = sum of cols (Equi) vs minus shared (Natural)"),
            ]
        },
    },
]


def build_row(mod: dict) -> dict:
    cls_folder = CLASS_FOLDER[mod["class_level"]]
    r_type = mod["resource_type"]
    subj_slug = slugify(mod["subject"])
    title_slug = slugify(mod["title"])
    file_path = f"interactive/{cls_folder}/{subj_slug}/{r_type}_{title_slug}.json"
    return {
        "title": mod["title"],
        "class_level": mod["class_level"],
        "subject": mod["subject"],
        "material_type": "Quiz" if r_type == "quiz" else "Reference",
        "resource_type": r_type,
        "description": mod["ai_summary"],
        "ai_summary": mod["ai_summary"],
        "interactive_payload": mod["interactive_payload"],
        "tags": mod.get("tags", []),
        "difficulty": mod.get("difficulty", "core"),
        "estimated_minutes": mod.get("estimated_minutes", 8),
        "file_path": file_path,
        "file_url": None,
        "file_type": "application/json",
        "uploader_id": ADMIN_USER_ID,
        "uploader_email": ADMIN_EMAIL,
        "uploader_name": "NeuroSync Interactive Vault",
        "status": "approved",
        "approval_status": "approved",
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Seed interactive Quizzes and Flashcards into Supabase.")
    parser.add_argument("--dry-run", action="store_true", help="Validate payloads and print summary without calling Supabase.")
    args = parser.parse_args()

    rows = [build_row(m) for m in INTERACTIVE_MODULES]

    if args.dry_run:
        quizzes = sum(1 for r in rows if r["resource_type"] == "quiz")
        decks = sum(1 for r in rows if r["resource_type"] == "flashcards")
        print(f"DRY_RUN OK: prepared {len(rows)} modules ({quizzes} quizzes, {decks} flashcard decks).")
        for r in rows:
            print(f" - [{r['class_level']}] [{r['resource_type'].upper()}] {r['title']} -> {r['file_path']}")
        return

    if not SERVICE_ROLE_KEY:
        raise SystemExit("ERROR: Set SUPABASE_SERVICE_ROLE_KEY in the environment before running.")

    headers = {
        "apikey": SERVICE_ROLE_KEY,
        "Authorization": f"Bearer {SERVICE_ROLE_KEY}",
        "Content-Type": "application/json",
        "Prefer": "resolution=merge-duplicates,return=minimal",
    }
    resp = requests.post(
        f"{SUPABASE_URL}/rest/v1/study_materials?on_conflict=file_path",
        headers=headers,
        json=rows,
        timeout=30,
    )
    if resp.status_code >= 300:
        raise SystemExit(f"Supabase upsert failed ({resp.status_code}): {resp.text}")
    print(f"SUCCESS: Upserted {len(rows)} interactive modules into public.study_materials.")


if __name__ == "__main__":
    main()
