"""
NeuroSync Study Vault Seeder & Local Class 10 Reconciler
--------------------------------------------------------
1. Uploads any missing local Class 10 PDFs from `assets/Study Library/class 10`
   into the Supabase `study-materials` bucket (`10th/...`).
2. Generates structured, text-selectable NCERT/CBSE PDF study modules for
   Classes 9, 10, 11, and 12 across all subjects, folders (`Notes`,
   `Chapter Wise Questions`, `Formula Sheets`, `Practice Paper`, `Pyq's`), and
   chapters, then uploads them to `study-materials` and registers approved rows
   in `public.study_materials`.

Usage:
  $env:SUPABASE_SERVICE_ROLE_KEY = "<service_role_key>"
  python scripts/seed_vault_materials.py
"""

from concurrent.futures import ThreadPoolExecutor, as_completed
import os
from pathlib import Path
import re
import textwrap
import threading
import time
from urllib.parse import quote
import requests
from requests.adapters import HTTPAdapter

SUPABASE_URL = os.environ.get("SUPABASE_URL", "https://wpluzesjitwmklpwvqlv.supabase.co").rstrip("/")
SERVICE_ROLE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
BUCKET = "study-materials"
ADMIN_USER_ID = os.environ.get("ADMIN_USER_ID", "05c09f85-3893-4932-aace-93c4ab29bf2c")
ADMIN_EMAIL = os.environ.get("ADMIN_EMAIL", "shivjisingh1259@gmail.com")
ROOT_DIR = Path(__file__).resolve().parent.parent
LOCAL_CLASS10_DIR = ROOT_DIR / "assets" / "Study Library" / "class 10"

if not SERVICE_ROLE_KEY:
    raise SystemExit("ERROR: Set SUPABASE_SERVICE_ROLE_KEY in the environment before running.")


_THREAD_LOCAL = threading.local()


def get_http() -> requests.Session:
    session = getattr(_THREAD_LOCAL, "session", None)
    if session is None:
        session = requests.Session()
        adapter = HTTPAdapter(pool_connections=4, pool_maxsize=4)
        session.mount("https://", adapter)
        session.headers.update({
            "apikey": SERVICE_ROLE_KEY,
            "Authorization": f"Bearer {SERVICE_ROLE_KEY}",
        })
        _THREAD_LOCAL.session = session
    return session


HTTP = get_http()


# ---------------------------------------------------------------------------
# Pure-Python Vector PDF Generator (Multi-page, Selectable Text, %PDF-1.4)
# ---------------------------------------------------------------------------

def _pdf_escape(text: str) -> str:
    ascii_text = text.encode("latin-1", "replace").decode("latin-1")
    return ascii_text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def build_pdf_bytes(
    class_label: str,
    subject: str,
    folder_label: str,
    title: str,
    sections: list[tuple[str, list[str]]],
) -> bytes:
    """Render a clean multi-page A4 PDF with header banner, wrapped sections, and footer."""
    page_w, page_h = 595, 842
    margin_x = 46
    usable_chars = 82

    pages_ops: list[list[str]] = []

    def start_page(page_num: int) -> tuple[list[str], float]:
        ops = [
            # Dark header band
            "0.05 0.05 0.06 rg",
            f"0 {page_h - 74} {page_w} 74 re f",
            # Accent orange bar
            "0.98 0.45 0.09 rg",
            f"0 {page_h - 78} {page_w} 4 re f",
            # Header text
            "BT /F2 9 Tf 0.98 0.45 0.09 rg",
            f"1 0 0 1 {margin_x} {page_h - 28} Tm ({_pdf_escape('NEUROSYNC STUDY VAULT  //  ' + class_label.upper() + '  //  ' + subject.upper())}) Tj ET",
            "BT /F2 14 Tf 1 1 1 rg",
            f"1 0 0 1 {margin_x} {page_h - 52} Tm ({_pdf_escape(title[:68])}) Tj ET",
            "BT /F1 8 Tf 0.72 0.72 0.76 rg",
            f"1 0 0 1 {margin_x} {page_h - 65} Tm ({_pdf_escape('Module: ' + folder_label + '   |   Curriculum: CBSE / NCERT Aligned')}) Tj ET",
            # Footer
            "BT /F1 8 Tf 0.45 0.45 0.50 rg",
            f"1 0 0 1 {margin_x} 26 Tm ({_pdf_escape('NeuroSync Digital Archive  |  Approved Study Resource')}) Tj ET",
            "BT /F1 8 Tf 0.45 0.45 0.50 rg",
            f"1 0 0 1 {page_w - 86} 26 Tm ({_pdf_escape(f'Page {page_num}')}) Tj ET",
        ]
        return ops, float(page_h - 104)

    page_num = 1
    ops, y = start_page(page_num)

    def ensure_space(needed: float):
        nonlocal ops, y, page_num
        if y - needed < 54:
            pages_ops.append(ops)
            page_num += 1
            ops, y = start_page(page_num)

    for heading, lines in sections:
        ensure_space(40)
        # Section heading pill + underline
        ops.append("BT /F2 11 Tf 0.92 0.35 0.05 rg")
        ops.append(f"1 0 0 1 {margin_x} {y:.1f} Tm ({_pdf_escape(heading)}) Tj ET")
        y -= 6
        ops.append("0.85 0.85 0.88 RG 0.7 w")
        ops.append(f"{margin_x} {y:.1f} m {page_w - margin_x} {y:.1f} l S")
        y -= 16

        for raw_line in lines:
            wrapped = textwrap.wrap(raw_line, width=usable_chars) or [""]
            for idx, line in enumerate(wrapped):
                ensure_space(16)
                prefix = "  " if idx > 0 and raw_line.startswith(("-", "*", "•")) else ""
                ops.append("BT /F1 10 Tf 0.12 0.12 0.14 rg")
                ops.append(f"1 0 0 1 {margin_x} {y:.1f} Tm ({_pdf_escape(prefix + line)}) Tj ET")
                y -= 14
            y -= 3
        y -= 8

    pages_ops.append(ops)

    # Assemble PDF objects
    objects: list[bytes] = []

    def add_obj(body: bytes) -> int:
        objects.append(body)
        return len(objects)

    catalog_id = add_obj(b"")  # placeholder 1
    pages_id = add_obj(b"")    # placeholder 2
    font_regular_id = add_obj(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
    font_bold_id = add_obj(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>")

    page_ids: list[int] = []
    for p_ops in pages_ops:
        stream_bytes = "\n".join(p_ops).encode("latin-1", "replace")
        content_id = add_obj(
            f"<< /Length {len(stream_bytes)} >>\nstream\n".encode("ascii")
            + stream_bytes
            + b"\nendstream"
        )
        page_id = add_obj(
            f"<< /Type /Page /Parent {pages_id} 0 R /MediaBox [0 0 {page_w} {page_h}] "
            f"/Resources << /Font << /F1 {font_regular_id} 0 R /F2 {font_bold_id} 0 R >> >> "
            f"/Contents {content_id} 0 R >>".encode("ascii")
        )
        page_ids.append(page_id)

    kids_str = " ".join(f"{pid} 0 R" for pid in page_ids)
    objects[catalog_id - 1] = f"<< /Type /Catalog /Pages {pages_id} 0 R >>".encode("ascii")
    objects[pages_id - 1] = f"<< /Type /Pages /Kids [{kids_str}] /Count {len(page_ids)} >>".encode("ascii")

    buf = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets = [0]
    for idx, obj_body in enumerate(objects, start=1):
        offsets.append(len(buf))
        buf.extend(f"{idx} 0 obj\n".encode("ascii"))
        buf.extend(obj_body)
        buf.extend(b"\nendobj\n")

    xref_pos = len(buf)
    buf.extend(f"xref\n0 {len(objects) + 1}\n".encode("ascii"))
    buf.extend(b"0000000000 65535 f \n")
    for off in offsets[1:]:
        buf.extend(f"{off:010d} 00000 n \n".encode("ascii"))

    buf.extend(
        f"trailer\n<< /Size {len(objects) + 1} /Root {catalog_id} 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii")
    )
    return bytes(buf)


# ---------------------------------------------------------------------------
# Curriculum Definitions (Classes 9, 10, 11, 12)
# Each chapter entry: (chapter_title, key_focus_summary, key_formula_or_rule)
# ---------------------------------------------------------------------------

def ch(title: str, focus: str, rule: str) -> tuple[str, str, str]:
    return (title, focus, rule)


CURRICULUM = {
    "9th": {
        "class_level": "Class 9",
        "notes_folders": {
            "Mathematics": [
                ch("Ch 01 Number Systems", "Rational & irrational numbers, decimal expansions, laws of exponents for real numbers.", "a^m * a^n = a^(m+n); (a^m)^n = a^(mn); rationalize 1/(sqrt(a)+sqrt(b))."),
                ch("Ch 02 Polynomials", "Degree of polynomials, zeroes, Remainder & Factor Theorems, algebraic identities.", "(x+y)^2 = x^2+2xy+y^2; x^3+y^3+z^3-3xyz = (x+y+z)(x^2+y^2+z^2-xy-yz-zx)."),
                ch("Ch 03 Coordinate Geometry", "Cartesian plane, quadrants, abscissa & ordinate, plotting ordered pairs (x, y).", "Quadrant signs: I(+,+), II(-,+), III(-,-), IV(+,-); origin = (0,0)."),
                ch("Ch 04 Linear Equations in Two Variables", "Standard form ax + by + c = 0, infinitely many solutions, graphical representation.", "Line parallel to x-axis: y = k; line parallel to y-axis: x = k."),
                ch("Ch 05 Introduction to Euclid's Geometry", "Axioms, postulates, definitions, and deductive geometric reasoning.", "Euclid's 5th Postulate governs parallel lines and interior angle sums."),
                ch("Ch 06 Lines and Angles", "Linear pair axiom, vertically opposite angles, parallel lines and transversal angle pairs.", "Corresponding & alternate interior angles are equal when lines are parallel."),
                ch("Ch 07 Triangles", "Congruence criteria (SAS, ASA, AAS, SSS, RHS) and triangle inequalities.", "Angles opposite equal sides are equal; sum of any two sides > third side."),
                ch("Ch 08 Quadrilaterals", "Properties of parallelograms, rectangles, rhombuses, squares, and Mid-point Theorem.", "Line joining midpoints of two sides of a triangle is parallel and half the third side."),
                ch("Ch 09 Circles", "Chords and their distances from center, angles subtended by arcs, cyclic quadrilaterals.", "Angle at center = 2 * angle at remaining circumference; opposite angles of cyclic quad sum to 180 deg."),
                ch("Ch 10 Heron's Formula", "Area of a triangle when all three sides a, b, c are known without height.", "s = (a+b+c)/2; Area = sqrt(s(s-a)(s-b)(s-c))."),
                ch("Ch 11 Surface Areas and Volumes", "Curved & total surface areas and volumes of right circular cones and spheres/hemispheres.", "Cone V = (1/3)pi*r^2*h, CSA = pi*r*l; Sphere V = (4/3)pi*r^3, SA = 4*pi*r^2."),
                ch("Ch 12 Statistics", "Collection & graphical presentation: bar graphs, histograms with varying widths, frequency polygons.", "Class mark = (Upper limit + Lower limit) / 2; Adjusted freq for variable width."),
            ],
            "Science/Physics": [
                ch("Ch 07 Motion", "Distance vs displacement, speed, velocity, uniform/non-uniform acceleration, v-t & s-t graphs.", "v = u + at; s = ut + (1/2)at^2; v^2 - u^2 = 2as."),
                ch("Ch 08 Force and Laws of Motion", "Balanced/unbalanced forces, inertia, Newton's three laws of motion, conservation of momentum.", "F = ma; Impulse = F*t = m(v-u); Total initial momentum = Total final momentum."),
                ch("Ch 09 Gravitation", "Universal law of gravitation, free fall, mass vs weight, thrust, pressure, Archimedes' principle.", "F = G*M*m/r^2; g = GM/R^2 (~9.8 m/s^2); Weight W = m*g; Density = Mass/Volume."),
                ch("Ch 10 Work and Energy", "Work done by constant force, kinetic & potential energy, conservation of energy, power.", "W = F*s*cos(theta); KE = (1/2)mv^2; PE = mgh; Power P = W/t (1 W = 1 J/s)."),
                ch("Ch 11 Sound", "Longitudinal waves, pitch/loudness/quality, speed of sound, echo, reverberation, ultrasound.", "v = lambda * nu; Minimum echo distance in air (~22 C) = 17.2 m."),
            ],
            "Science/Chemistry": [
                ch("Ch 01 Matter in Our Surroundings", "Particulate nature of matter, states of matter, effect of temperature & pressure, evaporation.", "0 C = 273.15 K; Latent heat of fusion/vaporization causes temperature plateau at phase change."),
                ch("Ch 02 Is Matter Around Us Pure", "Elements, compounds, homogeneous vs heterogeneous mixtures, solutions, colloids, Tyndall effect.", "Mass % = (Mass of solute / Mass of solution) * 100."),
                ch("Ch 03 Atoms and Molecules", "Laws of chemical combination, Dalton's atomic theory, atomic & molecular mass, chemical formulae.", "Law of conservation of mass & definite proportions; criss-cross valency for formulae."),
                ch("Ch 04 Structure of the Atom", "Thomson, Rutherford & Bohr models, subatomic particles, valency, isotopes and isobars.", "Max electrons in shell n = 2n^2; Mass number A = Z (protons) + N (neutrons)."),
            ],
            "Science/Biology": [
                ch("Ch 05 The Fundamental Unit of Life", "Prokaryotic vs eukaryotic cells, plasma membrane, osmosis, nucleus, mitochondria, plastids.", "ATP is energy currency synthesized by mitochondria; ribosomes synthesize proteins."),
                ch("Ch 06 Tissues", "Plant tissues (meristematic & permanent) and animal tissues (epithelial, connective, muscular, nervous).", "Xylem conducts water/minerals; phloem translocates food; neurons transmit impulses."),
                ch("Ch 12 Improvement in Food Resources", "Crop variety & production improvement, nutrient management, irrigation, animal husbandry.", "Kharif (monsoon) vs Rabi (winter) crops; organic manure vs chemical fertilizers."),
            ],
            "Social Science/History": [
                ch("Ch 01 The French Revolution", "Old Regime estates, storming of Bastille (1789), Declaration of Rights, Reign of Terror.", "1789 Revolution -> 1791 Constitution -> 1792 Republic -> 1804 Napoleon Emperor."),
                ch("Ch 02 Socialism in Europe and the Russian Revolution", "Liberals/radicals/conservatives, 1905 Bloody Sunday, Feb & Oct 1917 Revolutions, USSR.", "Bolsheviks led by Lenin nationalized banks/land; Stalin introduced collectivisation."),
                ch("Ch 03 Nazism and the Rise of Hitler", "Weimar Republic crisis, Great Depression, Nazi ideology, racial state & propaganda.", "Enabling Act (1933) established dictatorship in Germany; WWII ended 1945."),
                ch("Ch 04 Forest Society and Colonialism", "Commercial forestry, Forest Acts, shifting cultivation bans, Bastar & Java rebellions.", "Scientific forestry replaced mixed forests with single-species teak/sal plantations."),
            ],
            "Social Science/Geography": [
                ch("Ch 01 India Size and Location", "Latitudinal/longitudinal extent, Tropic of Cancer (23 deg 30' N), IST (82 deg 30' E), neighbors.", "India area = 3.28 million sq km (7th largest); 2 hr lag Gujarat to Arunachal."),
                ch("Ch 02 Physical Features of India", "Himalayan ranges, Northern Plains, Peninsular Plateau, Indian Desert, Coastal Plains, Islands.", "Himadri, Himachal, Shiwaliks; Deccan Trap volcanic plateau; Western vs Eastern Ghats."),
                ch("Ch 03 Drainage", "Himalayan vs Peninsular rivers (Indus, Ganga, Brahmaputra, Narmada, Godavari, Krishna).", "Perennial snow-fed Himalayan rivers vs seasonal rain-fed Peninsular rivers."),
                ch("Ch 04 Climate", "Controls of climate, Indian monsoon mechanism, El Nino, advancing & retreating monsoon seasons.", "Coriolis force & ITCZ shift drive southwest monsoon winds across India."),
                ch("Ch 05 Natural Vegetation and Wildlife", "Tropical evergreen, deciduous, thorn, montane & mangrove forests; biosphere reserves.", "Tropical deciduous (monsoon) forests are the most widespread in India."),
                ch("Ch 06 Population", "Population size, density, growth rate, age composition, sex ratio, literacy & NPP 2000.", "Birth rate - Death rate + Net migration = Population growth."),
            ],
            "Social Science/Civics": [
                ch("Ch 01 What is Democracy Why Democracy", "Features of democracy: elected rulers, free/fair elections, one-person-one-vote, rule of law.", "Democracy improves decision quality and enhances citizen dignity."),
                ch("Ch 02 Constitutional Design", "South African apartheid transition, Constituent Assembly, Preamble values of Indian Constitution.", "Sovereign, Socialist, Secular, Democratic, Republic; Justice, Liberty, Equality, Fraternity."),
                ch("Ch 03 Electoral Politics", "Reserved constituencies, voters' list, Model Code of Conduct, independent Election Commission.", "First-past-the-post system in Lok Sabha & State Assembly elections."),
                ch("Ch 04 Working of Institutions", "Parliament (Lok Sabha & Rajya Sabha), Political vs Permanent Executive, Supreme Court.", "Lok Sabha holds supreme power over money bills; Judiciary exercises judicial review."),
                ch("Ch 05 Democratic Rights", "Six Fundamental Rights (Articles 14-32), writ jurisdiction, NHRC, Right to Constitutional Remedies.", "Article 32 (Right to Constitutional Remedies) is the heart & soul of the Constitution."),
            ],
            "Social Science/Economics": [
                ch("Ch 01 The Story of Village Palampur", "Factors of production: land, labour, physical capital (fixed & working), human capital.", "Multiple cropping & HYV seeds raised yield during Green Revolution."),
                ch("Ch 02 People as Resource", "Human capital formation via education & healthcare, economic activities, seasonal/disguised unemployment.", "Investment in human resource yields higher productivity & long-term GDP growth."),
                ch("Ch 03 Poverty as a Challenge", "Poverty line, multidimensional poverty indicators, vulnerable groups, anti-poverty schemes.", "MGNREGA guarantees 100 days of wage employment to rural households."),
                ch("Ch 04 Food Security in India", "Availability, accessibility & affordability; Buffer stock, MSP, Public Distribution System (PDS).", "FCI procures food grains at MSP and distributes via Fair Price Shops."),
            ],
            "English": [
                ch("Ch 01 Beehive Prose - The Fun They Had & Sound of Music", "Themes of future digital schooling vs human empathy, perseverance of Evelyn Glennie & Bismillah Khan.", "Focus on character sketches, theme contrasts, and inference questions."),
                ch("Ch 02 Beehive Prose - Little Girl, Truly Beautiful Mind & Snake", "Parent-child empathy, Einstein's humanism, humour in The Snake and the Mirror.", "Quote key textual evidence when answering 4-6 mark value questions."),
                ch("Ch 03 Beehive Poetry Collection", "The Road Not Taken, Wind, Rain on the Roof, Lake Isle of Innisfree, Legend of the Northland.", "Identify rhyme scheme, metaphor, personification, alliteration, and central message."),
                ch("Ch 04 Moments Supplementary Reader", "The Lost Child, Adventures of Toto, Iswaran, In the Kingdom of Fools, Happy Prince.", "Analyze moral irony, narrative pacing, and turning points."),
                ch("Ch 05 Grammar - Tenses, Modals & Subject-Verb Concord", "Error correction, gap-filling, reported speech transformations, determiners.", "Singular subject takes singular verb; shift tenses in indirect speech."),
                ch("Ch 06 Writing Skills - Descriptive Paragraph & Story", "Descriptive essays (person/place/event), diary entry format, short story structure.", "Follow format: Date/Day/Salutation for diary; clear plot arc for stories."),
            ],
            "Hindi": [
                ch("Ch 01 Kshitij Gadya - Do Bailon Ki Katha & Lhasa Ki Aur", "Premchand's symbol of freedom & unity; Rahul Sankrityayan's Tibetan travelogue.", "Highlight social themes, character traits, and cultural details."),
                ch("Ch 02 Kshitij Gadya - Upbhoktavad & Sanwale Sapnon Ki Yaad", "Critique of consumerism; tribute to ornithologist Salim Ali.", "Distinguish central argument from supporting examples."),
                ch("Ch 03 Kshitij Kavya - Kabir, Lalldyad, Raskhan & Makhanlal", "Sakhiyan & Sabad, Vaakh, Savaiye, Kaidi aur Kokila poetic bhavarth.", "Explain bhavarth with shilp-saundarya (ras, alankar, bhasha)."),
                ch("Ch 04 Kritika - Is Jal Pralay Mein & Mere Sang Ki Auraten", "Disaster eyewitness account; progressive values across generations.", "Write concise character-focused answers in clear Hindi prose."),
                ch("Ch 05 Hindi Vyakaran & Lekhan", "Upsarg, Pratyay, Samas, Arth ki drishti se Vakya Bhed, Alankar, Patra & Anuchhed.", "Master Samas vigrah and Anupras/Yamak/Shlesh/Upma/Rupak alankar."),
            ],
            "Information Technology": [
                ch("Unit 01 Communication & Self-Management Skills", "Verbal/non-verbal/visual communication, 7Cs, stress management, self-motivation & goal setting.", "7Cs: Clear, Concise, Concrete, Correct, Coherent, Complete, Courteous."),
                ch("Unit 02 ICT Skills", "Operating system basics, file management, internet safety, email protocols & cyber hygiene.", "Use strong passwords, 2FA, and verify HTTPS before entering credentials."),
                ch("Unit 03 Digital Documentation (LibreOffice Writer)", "Styles & formatting, inserting/cropping images, templates, table of contents & mail merge.", "Mail Merge combines main document with data source for bulk letters."),
                ch("Unit 04 Electronic Spreadsheet (LibreOffice Calc)", "Consolidating data, subtotals, goal seek, scenarios, macros, linking sheets & sharing.", "Relative ($-free) vs absolute ($A$1) cell referencing in formulas."),
                ch("Unit 05 Digital Presentation (LibreOffice Impress)", "Slide layouts, master slides, custom animations, transitions & multimedia embedding.", "Keep max 5-6 bullets per slide with high contrast typography."),
            ],
        },
        "formula_subjects": ["Mathematics", "Science", "Social Science"],
        "paper_subjects": ["Mathematics", "Science", "Social Science", "English", "Hindi", "Information Technology"],
    },
    "10th": {
        "class_level": "Class 10",
        "notes_folders": {
            "Maths/Chapter Wise Questions": [
                ch("Ch 01 Real Numbers Practice QA", "Euclid's Fundamental Theorem of Arithmetic, HCF/LCM relation, irrationality proofs.", "HCF(a,b) * LCM(a,b) = a * b; prove sqrt(2), sqrt(3), sqrt(5) irrational."),
                ch("Ch 02 Polynomials Practice QA", "Graphical zeroes, relationship between zeroes & coefficients of quadratic/cubic polynomials.", "alpha + beta = -b/a; alpha*beta = c/a; p(x) = k[x^2 - (sum)x + prod]."),
                ch("Ch 03 Pair of Linear Equations Practice QA", "Consistent/inconsistent conditions, substitution & elimination methods, word problems.", "a1/a2 != b1/b2 unique; a1/a2 = b1/b2 = c1/c2 coincident; != c1/c2 parallel."),
                ch("Ch 04 Quadratic Equations Practice QA", "Factorization, quadratic formula, discriminant & nature of roots, speed/age word problems.", "x = (-b +/- sqrt(b^2 - 4ac)) / 2a; D = b^2 - 4ac (>0 real distinct, =0 equal)."),
                ch("Ch 05 Arithmetic Progressions Practice QA", "nth term, sum of first n terms, common difference, word problems on savings & rows.", "a_n = a + (n-1)d; S_n = (n/2)[2a + (n-1)d] = (n/2)(a + l)."),
                ch("Ch 06 Triangles Practice QA", "Basic Proportionality Theorem (Thales), similarity criteria (AAA, SAS, SSS), ratio properties.", "If DE || BC in triangle ABC, then AD/DB = AE/EC."),
                ch("Ch 07 Coordinate Geometry Practice QA", "Distance formula, section formula (internal division), midpoint formula, collinearity.", "d = sqrt((x2-x1)^2 + (y2-y1)^2); P = ((m1x2+m2x1)/(m1+m2), (m1y2+m2y1)/(m1+m2))."),
                ch("Ch 08 Introduction to Trigonometry Practice QA", "Trigonometric ratios, standard angles (0..90 deg), fundamental trigonometric identities.", "sin^2(A)+cos^2(A)=1; 1+tan^2(A)=sec^2(A); 1+cot^2(A)=csc^2(A)."),
                ch("Ch 09 Applications of Trigonometry Practice QA", "Angle of elevation, angle of depression, line of sight, multi-triangle height/distance problems.", "Draw labeled right-angled diagram first; tan(theta) = opposite / adjacent."),
                ch("Ch 10 Circles Practice QA", "Tangent perpendicular to radius, equal lengths of tangents from an external point.", "Theorem 10.1 & 10.2: Tangents from external point subtend equal angles at center."),
                ch("Ch 11 Areas Related to Circles Practice QA", "Area of sector, length of arc, area of minor and major segments.", "Sector area = (theta/360)*pi*r^2; Arc length = (theta/360)*2*pi*r."),
                ch("Ch 12 Surface Areas and Volumes Practice QA", "Combinations of solids (cone+hemisphere, cylinder+hemisphere) for TSA and volume.", "Add exposed CSAs for combined surface area; sum individual volumes."),
                ch("Ch 13 Statistics Practice QA", "Grouped mean (direct, assumed mean, step deviation), mode, median & empirical relation.", "Mode = 3*Median - 2*Mean; Median = l + ((n/2 - cf)/f)*h."),
                ch("Ch 14 Probability Practice QA", "Classical probability, complementary events, cards (52), dice, coins & geometric outcomes.", "0 <= P(E) <= 1; P(E) + P(not E) = 1."),
            ],
            "English": [
                ch("Ch 01 A Letter to God & Dust of Snow & Fire and Ice", "Irony of faith in Lencho; Robert Frost's symbolism of nature & human emotion.", "Contrast Lencho's unwavering faith with the postmaster's quiet generosity."),
                ch("Ch 02 Nelson Mandela Long Walk to Freedom & A Tiger in the Zoo", "End of apartheid, twin obligations, courage vs captivity contrast.", "Highlight how oppression dehumanizes both the oppressed and the oppressor."),
                ch("Ch 03 Two Stories about Flying & How to Tell Wild Animals", "Overcoming fear (Young Seagull), mystery of Black Aeroplane, humorous poetic devices.", "Identify imagery, alliteration, and internal conflict resolution."),
                ch("Ch 04 From the Diary of Anne Frank & Amanda", "Anne's candid voice in hiding, adolescent longing for freedom in Amanda.", "Analyze diary style and parent-child communication themes."),
                ch("Ch 05 Glimpses of India & The Trees", "Baker from Goa, Coorg heritage, Assam tea; Adrienne Rich's freedom metaphor.", "Note cultural details and ecological/feminist symbolism."),
                ch("Ch 06 Madam Rides the Bus & Sermon at Benares", "Valli's curiosity and encounter with mortality; Buddha's teaching to Kisa Gotami.", "Connect Valli's realization to universal acceptance of impermanence."),
                ch("Ch 07 Footprints Without Feet Key Chapters", "Triumph of Surgery, Thief's Story, Midnight Visitor, Question of Trust, Necklace, Bholi.", "Focus on character transformation (Hari Singh, Matilda, Bholi)."),
                ch("Ch 08 Grammar & Analytical Paragraph / Formal Letter", "Modals, determiners, tenses, reported speech, letter to Editor/Complaint & data paragraph.", "Use formal tone, sender/receiver blocks, and data comparison connectors."),
            ],
            "Hindi": [
                ch("Ch 01 Kshitij Kavya - Surdas ke Pad & Ram-Lakshman-Parshuram Samvad", "Bhramargeet bhakti & wit; Tulsidas's heroic dialogue in Awadhi.", "Cite Veer & Shringar ras elements and dohachaupai meter."),
                ch("Ch 02 Kshitij Kavya - Aatmakathya, Utsah & At Nahi Rahi Hai", "Jaishankar Prasad's modesty; Nirala's revolutionary cloud & spring imagery.", "Explain Chhayavadi symbolism and Maanvikaran alankar."),
                ch("Ch 03 Kshitij Gadya - Netaji ka Chashma & Balgobin Bhagat", "Quiet patriotism of Captain; Kabirpanthi ideals & social reform.", "Emphasize ordinary citizens' contributions to nation and humanity."),
                ch("Ch 04 Kshitij Gadya - Lakhnavi Andaaz & Ek Kahani Yah Bhi", "Satire on hollow aristocracy; Mannu Bhandari's autobiography.", "Identify irony and formative family/teacher influences."),
                ch("Ch 05 Kritika - Mata ka Anchal & Sana Sana Hath Jodi", "Childhood innocence in rural India; Himalayan travelogue & ecological sensitivity.", "Note folk elements and contrast between urban rush and mountain serenity."),
                ch("Ch 06 Hindi Vyakaran & Rachnatmak Lekhan", "Rachna ke Aadhar par Vakya Bhed, Vachya, Pad Parichay, Alankar, Patra, E-mail & Vigyapan.", "Practice Kartri/Karma/Bhav vachya conversions and 5-part Pad Parichay."),
            ],
            "Information Technology": [
                ch("Unit 01 Digital Documentation Advanced (Writer)", "Creating/updating styles, image anchoring & text wrapping, templates, Table of Contents.", "Hierarchy of Heading 1..3 drives automatic Table of Contents generation."),
                ch("Unit 02 Electronic Spreadsheet Advanced (Calc)", "Consolidate, Subtotal, What-If Scenarios, Goal Seek, Solver, Macros & Hyperlinks.", "Goal Seek adjusts one input cell to achieve a target formula output."),
                ch("Unit 03 Database Management System (RDBMS & SQL)", "Tables, primary & foreign keys, data types, Base forms/reports, SQL SELECT/INSERT/UPDATE.", "Primary key enforces uniqueness and NOT NULL on every record."),
                ch("Unit 04 Maintain Healthy, Safe & Secure Working Environment", "Ergonomics, electrical & fire safety, first aid, cyber & data protection.", "Follow 20-20-20 eye rule and maintain proper posture & emergency exits."),
            ],
        },
        "formula_subjects": ["Mathematics", "Physics & Chemistry", "Biology", "Social Science"],
        "paper_subjects": [],  # Already covered by real KV OEF Question/Sample papers
    },
    "11th": {
        "class_level": "Class 11",
        "notes_folders": {
            "Mathematics": [
                ch("Ch 01 Sets", "Roster & set-builder forms, subsets, power set, Venn diagrams, De Morgan's laws.", "n(A U B) = n(A) + n(B) - n(A int B); (A U B)' = A' int B'."),
                ch("Ch 02 Relations and Functions", "Cartesian product, domain, codomain, range, standard real functions & graphs.", "Number of relations from A(p) to B(q) = 2^(pq)."),
                ch("Ch 03 Trigonometric Functions", "Radian measure, compound/multiple angle formulae, general trig identities.", "180 deg = pi rad; sin(A+/-B) = sinAcosB +/- cosAsinB; cos2x = cos^2x - sin^2x."),
                ch("Ch 04 Complex Numbers and Quadratic Equations", "Algebra of complex numbers z = a + ib, modulus, conjugate, Argand plane.", "i^2 = -1; |z| = sqrt(a^2+b^2); z * conj(z) = |z|^2."),
                ch("Ch 05 Linear Inequalities", "Algebraic solutions of linear inequalities in one variable on the number line.", "Multiplying/dividing by a negative number reverses the inequality sign."),
                ch("Ch 06 Permutations and Combinations", "Fundamental principle of counting, nPr, nCr, factorial properties & arrangements.", "nPr = n!/(n-r)!; nCr = n!/(r!(n-r)!); nCr + nC(r-1) = (n+1)Cr."),
                ch("Ch 07 Binomial Theorem", "Expansion of (a + b)^n for positive integral n, Pascal's triangle, general term.", "(a+b)^n = sum(k=0..n) nCk * a^(n-k) * b^k."),
                ch("Ch 08 Sequences and Series", "Geometric progression (GP), general term, sum of n terms, infinite GP, AM >= GM.", "a_n = a*r^(n-1); S_n = a(r^n - 1)/(r - 1); AM >= GM for positive reals."),
                ch("Ch 09 Straight Lines", "Slope of line, point-slope, slope-intercept, intercept, normal form & distance to line.", "d = |Ax1 + By1 + C| / sqrt(A^2 + B^2); m1*m2 = -1 for perpendicular lines."),
                ch("Ch 10 Conic Sections", "Standard equations & properties of circle, parabola, ellipse, and hyperbola.", "Ellipse: x^2/a^2 + y^2/b^2 = 1 (c^2 = a^2 - b^2); Hyperbola: c^2 = a^2 + b^2."),
                ch("Ch 11 Introduction to Three Dimensional Geometry", "Octants in 3D space, distance between two points in R^3.", "d = sqrt((x2-x1)^2 + (y2-y1)^2 + (z2-z1)^2)."),
                ch("Ch 12 Limits and Derivatives", "Standard limits, first principle of derivative, product & quotient rules.", "lim(x->0) sinx/x = 1; d/dx(x^n) = n*x^(n-1); (u/v)' = (u'v - uv')/v^2."),
                ch("Ch 13 Statistics", "Mean deviation about mean/median, variance and standard deviation for grouped data.", "Variance sigma^2 = (1/N)*sum(f_i*(x_i - x_bar)^2)."),
                ch("Ch 14 Probability", "Random experiments, sample space, axiomatic probability, mutually exclusive events.", "P(A U B) = P(A) + P(B) - P(A int B); P(A') = 1 - P(A)."),
            ],
            "Physics": [
                ch("Ch 01 Units and Measurements", "SI base & supplementary units, significant figures, dimensional analysis & homogeneity.", "Check formula validity by equating [LHS] = [RHS] in M, L, T."),
                ch("Ch 02 Motion in a Straight Line", "Instantaneous velocity & acceleration, calculus kinematics, relative velocity in 1D.", "v = dx/dt; a = dv/dt = v(dv/dx); area under v-t graph = displacement."),
                ch("Ch 03 Motion in a Plane", "Vectors, dot/cross basics, projectile motion, uniform circular motion.", "Range R = u^2*sin(2*theta)/g; Centripetal acceleration a_c = v^2/r."),
                ch("Ch 04 Laws of Motion", "Newton's laws, static/kinetic friction, circular banking of roads, free body diagrams.", "f_s <= mu_s * N; max banked speed without friction v = sqrt(r*g*tan(theta))."),
                ch("Ch 05 Work, Energy and Power", "Work-energy theorem, conservative vs non-conservative forces, elastic/inelastic collisions.", "W_net = delta KE; PE of spring = (1/2)k*x^2."),
                ch("Ch 06 System of Particles and Rotational Motion", "Center of mass, torque, angular momentum, moment of inertia, parallel/perpendicular axis theorems.", "tau = I*alpha; L = I*omega; I = I_cm + M*d^2."),
                ch("Ch 07 Gravitation", "Kepler's laws, variation of g with altitude/depth, gravitational PE, escape & orbital speed.", "v_escape = sqrt(2GM/R) = sqrt(2)*v_orbital."),
                ch("Ch 08 Mechanical Properties of Solids", "Stress-strain curve, Hooke's law, Young's, bulk & shear moduli, elastic potential energy.", "Y = (F*L)/(A*delta L); Elastic energy density = (1/2)*stress*strain."),
                ch("Ch 09 Mechanical Properties of Fluids", "Pascal's law, buoyancy, streamline flow, Bernoulli's theorem, viscosity & surface tension.", "P + (1/2)rho*v^2 + rho*g*h = constant; Stokes drag F = 6*pi*eta*r*v."),
                ch("Ch 10 Thermal Properties of Matter", "Thermal expansion, calorimetry, conduction, Newton's law of cooling, blackbody radiation.", "H = k*A*delta T / L; Wien's law lambda_m * T = b."),
                ch("Ch 11 Thermodynamics", "Zeroth, First & Second Laws, isothermal/adiabatic/isobaric processes, Carnot efficiency.", "delta Q = delta U + delta W; Carnot eta = 1 - T_c/T_h."),
                ch("Ch 12 Kinetic Theory", "Ideal gas assumptions, pressure of ideal gas, RMS speed, degrees of freedom & equipartition.", "P = (1/3)rho*v_rms^2; v_rms = sqrt(3RT/M); E = (f/2)k_B*T."),
                ch("Ch 13 Oscillations", "SHM equation, phase, velocity/acceleration/energy in SHM, simple pendulum & spring.", "a = -omega^2 * x; T_pendulum = 2*pi*sqrt(L/g); T_spring = 2*pi*sqrt(m/k)."),
                ch("Ch 14 Waves", "Progressive waves, speed in string & gas, superposition, standing waves & beats.", "v_string = sqrt(T/mu); Beat frequency = |nu1 - nu2|."),
            ],
            "Chemistry": [
                ch("Ch 01 Some Basic Concepts of Chemistry", "Mole concept, molar mass, stoichiometry, limiting reagent, molarity & molality.", "n = mass / molar mass; M1*V1 = M2*V2 (dilution); Molality is temp-independent."),
                ch("Ch 02 Structure of Atom", "Bohr model, de Broglie wavelength, Heisenberg uncertainty, quantum numbers, Aufbau/Hund/Pauli.", "lambda = h/(mv); delta x * delta p >= h/(4*pi); orbitals = n^2."),
                ch("Ch 03 Classification of Elements and Periodicity", "Modern periodic law, trends in atomic radius, ionization enthalpy, electron gain & electronegativity.", "Across period: size decreases, IE & EN increase; down group: size increases."),
                ch("Ch 04 Chemical Bonding and Molecular Structure", "Lewis structures, VSEPR geometries, hybridization (sp/sp2/sp3), MOT & bond order.", "Bond order = (N_b - N_a)/2; higher bond order means shorter, stronger bond."),
                ch("Ch 05 Chemical Thermodynamics", "First law, enthalpy, Hess's law, entropy, Gibbs free energy & spontaneity.", "delta G = delta H - T*delta S (< 0 for spontaneous process)."),
                ch("Ch 06 Equilibrium", "Law of mass action, Kp & Kc, Le Chatelier's principle, pH, buffers & solubility product.", "Kp = Kc*(RT)^(delta n_g); pH = -log10[H+]; pH + pOH = 14 at 298 K."),
                ch("Ch 07 Redox Reactions", "Oxidation numbers, balancing by ion-electron/oxidation-number method, electrode potentials.", "OIL RIG: Oxidation Is Loss, Reduction Is Gain of electrons."),
                ch("Ch 08 Organic Chemistry - Basic Principles", "IUPAC nomenclature, structural/stereoisomerism, inductive, resonance & hyperconjugation.", "Carbocation stability order: 3 deg > 2 deg > 1 deg > methyl."),
                ch("Ch 09 Hydrocarbons", "Alkanes, alkenes, alkynes, benzene aromaticity, Markovnikov rule & electrophilic substitution.", "Huckel's rule for aromaticity: planar cyclic conjugated (4n+2) pi electrons."),
            ],
            "Biology": [
                ch("Ch 01 The Living World", "Taxonomic hierarchy, binomial nomenclature rules, biodiversity classification.", "Genus capitalized, species lowercase, italicized/underlined separately."),
                ch("Ch 02 Biological Classification", "Five-kingdom system (Monera, Protista, Fungi, Plantae, Animalia), viruses & viroids.", "Whittaker (1969): cell structure, body organization, nutrition mode."),
                ch("Ch 03 Plant Kingdom", "Algae, Bryophytes, Pteridophytes, Gymnosperms & Angiosperms life cycles.", "Bryophytes are amphibians of plant kingdom; Gymnosperms bear naked seeds."),
                ch("Ch 04 Animal Kingdom", "Basis of classification, coelom, symmetry & phylum characteristics Porifera to Chordata.", "Notochord, dorsal hollow nerve cord, pharyngeal gill slits define Chordata."),
                ch("Ch 05 Morphology of Flowering Plants", "Root/stem/leaf modifications, inflorescence, aestivation, placentation & floral families.", "Floral formula symbols: K (calyx), C (corolla), A (androecium), G (gynoecium)."),
                ch("Ch 06 Anatomy of Flowering Plants", "Tissue systems (epidermal, ground, vascular), dicot vs monocot root/stem/leaf.", "Open vascular bundles (cambium present) enable secondary growth in dicots."),
                ch("Ch 07 Structural Organisation in Animals", "Frog anatomy, digestive/circulatory/nervous/reproductive systems & organ tissues.", "Cutaneous and pulmonary respiration adapt amphibians to land and water."),
                ch("Ch 08 Cell - The Unit of Life", "Endomembrane system, fluid mosaic model, mitochondria, chloroplast & cytoskeleton.", "Singer & Nicolson fluid mosaic model describes quasi-fluid lipid bilayer."),
                ch("Ch 09 Biomolecules", "Carbohydrates, amino acids, proteins, nucleic acids, enzymes & activation energy.", "Enzymes lower activation energy without altering reaction equilibrium."),
                ch("Ch 10 Cell Cycle and Cell Division", "Interphase (G1, S, G2), mitosis stages, meiosis I (crossing over) & meiosis II.", "DNA replicates in S phase; crossing over occurs at pachytene of prophase I."),
                ch("Ch 11 Photosynthesis in Higher Plants", "Light reaction (Z-scheme, photophosphorylation), Calvin cycle (C3) & C4 Hatch-Slack pathway.", "RuBisCO fixes CO2 in C3; PEPcase first fixes CO2 in C4 mesophyll cells."),
                ch("Ch 12 Respiration in Plants", "Glycolysis, Krebs cycle, electron transport system, RQ & amphibolic pathway.", "Net ATP gain per glucose in aerobic respiration = 36-38 ATP."),
                ch("Ch 13 Plant Growth and Development", "Growth curves, differentiation, PGRs (Auxin, Gibberellin, Cytokinin, Ethylene, ABA).", "Auxin promotes apical dominance; ABA acts as stress/dormancy hormone."),
                ch("Ch 14 Breathing & Body Fluids (Human Physiology I)", "Respiratory volumes, O2-Hb dissociation curve, cardiac cycle, ECG & blood groups.", "Cardiac output = Stroke volume * Heart rate (~5 L/min); P-QRS-T ECG waves."),
                ch("Ch 15 Excretory, Locomotion & Neural/Chemical Control (II)", "Nephron counter-current mechanism, sarcomere sliding filament, synapse & endocrine glands.", "ADH & RAAS regulate osmolarity; Na+/K+ pump maintains -70 mV resting potential."),
            ],
            "Computer Science": [
                ch("Ch 01 Computer Systems & Organisation", "CPU, memory hierarchy, I/O devices, OS functions, Boolean logic & logic gates.", "De Morgan's Laws: (A+B)' = A'.B' and (A.B)' = A'+B'."),
                ch("Ch 02 Encoding Schemes and Number Systems", "Binary, octal, decimal, hexadecimal conversions, ASCII, ISCII & UTF-8 Unicode.", "Convert binary to hex in 4-bit groups; UTF-8 is variable-width (1-4 bytes)."),
                ch("Ch 03 Emerging Trends", "AI, Machine Learning, NLP, IoT, Cloud (IaaS/PaaS/SaaS), Blockchain & Big Data.", "IaaS provides virtual hardware; SaaS delivers ready web applications."),
                ch("Ch 04 Introduction to Problem Solving", "Flowcharts, pseudocode, algorithm efficiency & decomposition.", "Verify algorithms with boundary/edge test cases before coding."),
                ch("Ch 05 Getting Started with Python", "Tokens, keywords, mutable vs immutable types, operators, I/O & expressions.", "Precedence: () > ** > *,/,//,% > +,- > comparisons > not > and > or."),
                ch("Ch 06 Flow of Control", "if-elif-else, for & while loops, range(), break, continue & nested patterns.", "else on a loop executes only when loop finishes without break."),
                ch("Ch 07 Functions & Scope", "def, positional/default/keyword parameters, return values, local vs global scope.", "Avoid mutable default args like def f(x=[]); use None instead."),
                ch("Ch 08 Strings", "Indexing, slicing [start:stop:step], immutability & built-in string methods.", "Strings are immutable; methods like .split(), .strip(), .join() return new objects."),
                ch("Ch 09 Lists", "Mutable sequences, list comprehension, append vs extend, sorting & traversal.", "list.sort() mutates in place; sorted(list) returns a new sorted list."),
                ch("Ch 10 Tuples and Dictionaries", "Immutable tuples, key-value hashing in dictionaries, .get(), .items() & frequency maps.", "Dictionary keys must be immutable (hashable) types like str, int, tuple."),
                ch("Ch 11 Societal Impact", "Digital footprints, netiquette, IPR, plagiarism, cybercrime & IT Act 2000.", "Respect open-source licenses (MIT/GPL) and cite original authors."),
            ],
            "Accountancy": [
                ch("Ch 01 Introduction to Accounting", "Objectives, advantages, users of accounting info, qualitative characteristics & basic terms.", "Assets = Liabilities + Capital (fundamental accounting equation)."),
                ch("Ch 02 Theory Base of Accounting", "GAAP, going concern, accrual, consistency, conservatism, GST & Ind AS basics.", "Prudence principle: anticipate no profit, provide for all probable losses."),
                ch("Ch 03 Recording of Transactions I", "Source documents, vouchers, double-entry rules, Journal & Ledger posting.", "Debit what comes in / expenses; Credit what goes out / incomes."),
                ch("Ch 04 Recording of Transactions II", "Cash Book (single/double column), Purchase/Sales Books & Petty Cash Book.", "Contra entry (C) affects both Cash and Bank columns simultaneously."),
                ch("Ch 05 Bank Reconciliation Statement", "Causes of difference between Cash Book bank balance & Pass Book, BRS preparation.", "Add unpresented cheques; subtract uncollected cheques from Cash Book balance."),
                ch("Ch 06 Trial Balance and Rectification of Errors", "Errors of omission, commission, principle & compensating; Suspense Account.", "Two-sided errors don't affect Trial Balance totals; one-sided use Suspense A/c."),
                ch("Ch 07 Depreciation, Provisions and Reserves", "Straight Line Method (SLM) vs Written Down Value (WDV), asset disposal & reserves.", "SLM annual dep = (Cost - Scrap) / Useful Life; WDV applies fixed % on book value."),
                ch("Ch 08 Financial Statements of Sole Proprietorship", "Trading A/c, P&L A/c, Balance Sheet with adjustments (closing stock, outstanding, prepaid).", "Every adjustment appears in two places: Trading/P&L and Balance Sheet."),
            ],
            "Business Studies": [
                ch("Ch 01 Evolution and Fundamentals of Business", "Economic vs non-economic activities, business/profession/employment, business risks & objectives.", "Profit is essential for survival, growth & reward for risk-bearing."),
                ch("Ch 02 Forms of Business Organisations", "Sole proprietorship, HUF, Partnership, Cooperative Society & Joint Stock Company.", "Company has separate legal entity, perpetual succession & limited liability."),
                ch("Ch 03 Private, Public and Global Enterprises", "Departmental undertakings, Statutory corporations, Government companies & MNCs.", "Govt company has >= 51% paid-up share capital held by central/state govt."),
                ch("Ch 04 Business Services", "Banking (NEFT/RTGS/UPI), Insurance principles (utmost good faith, indemnity), Warehousing.", "Principle of indemnity excludes life insurance; applies to fire & marine."),
                ch("Ch 05 Emerging Modes of Business", "e-Business (B2B, B2C, C2C, Intra-B), digital payments & cybersecurity awareness.", "e-Business covers broader internal operations beyond e-Commerce."),
                ch("Ch 06 Social Responsibilities of Business", "Responsibilities toward shareholders, workers, consumers, government & environment.", "Business ethics build long-term brand trust and regulatory goodwill."),
                ch("Ch 07 Sources of Business Finance", "Owner's funds vs borrowed funds: equity/preference shares, debentures, retained earnings.", "Equity shares carry voting rights & residual risk; debentures carry fixed interest."),
                ch("Ch 08 Small Business and Entrepreneurship", "MSME classification, startup ecosystem, IPR & institutional support (NSIC/SIDBI).", "MSMEs drive employment, regional balance & export diversification."),
                ch("Ch 09 Internal and International Trade", "Wholesale vs retail, GST, export-import procedures, Letter of Credit & WTO.", "Bill of Lading is title document in sea freight; LC secures exporter payment."),
            ],
            "Economics": [
                ch("Ch 01 Statistics - Introduction & Collection of Data", "Primary vs secondary data, census vs sampling, questionnaire design & NSSO.", "Random sampling minimizes selection bias in statistical surveys."),
                ch("Ch 02 Organisation & Presentation of Data", "Frequency distributions, bar diagrams, pie charts, histograms, ogives.", "Ogive intersection (less-than & more-than) gives the Median."),
                ch("Ch 03 Measures of Central Tendency & Dispersion", "Arithmetic mean, median, mode, standard deviation & Lorenz curve.", "Sum of deviations from arithmetic mean is always zero."),
                ch("Ch 04 Correlation & Index Numbers", "Karl Pearson's r, Spearman's rank correlation, Laspeyres, Paasche & CPI.", "r lies in [-1, +1]; Laspeyres uses base-year quantities as weights."),
                ch("Ch 05 Microeconomics - Consumer's Equilibrium", "TU & MU, Law of Diminishing Marginal Utility, indifference curves & budget line.", "Consumer equilibrium: MRS_XY = P_X / P_Y (IC tangent to budget line)."),
                ch("Ch 06 Demand & Elasticity of Demand", "Law of demand, movement vs shift, price elasticity (Ed) & factors affecting Ed.", "Ed = (% change in Q_d) / (% change in P); |Ed| > 1 is elastic demand."),
                ch("Ch 07 Production Function, Cost & Revenue", "Law of variable proportions (TP, MP, AP), TC/TFC/TVC/AC/MC, TR/AR/MR.", "MC cuts AC and AVC at their respective minimum points from below."),
                ch("Ch 08 Supply & Market Equilibrium (Perfect Competition)", "Law of supply, elasticity of supply, equilibrium price & price ceiling/floor.", "Producer equilibrium: MC = MR and MC is rising at point of intersection."),
            ],
            "History": [
                ch("Ch 01 Writing and City Life", "Mesopotamian civilization, cuneiform script, Ur & Mari urban economy, temple & trade.", "Tigris-Euphrates surplus agriculture enabled specialized crafts and writing."),
                ch("Ch 02 An Empire Across Three Continents", "Roman Empire (Augustus to Constantine), slavery, Mediterranean trade & late antiquity.", "Solidus gold coin and bureaucratic reforms stabilized late Roman administration."),
                ch("Ch 03 Nomadic Empires", "Genghis Khan, Mongol military organization (tuman), Yasa code & Pax Mongolica.", "Courier system (Yam) and trade security connected East Asia to Europe."),
                ch("Ch 04 The Three Orders", "European feudalism: clergy, nobility, peasantry; manorial estate & cathedral towns.", "Agricultural innovations (heavy plough, three-field system) boosted town growth."),
                ch("Ch 05 Changing Cultural Traditions", "Italian Renaissance, humanism, printing press, scientific revolution & Reformation.", "Gutenberg's movable type accelerated spread of humanist and scientific texts."),
                ch("Ch 06 Displacing Indigenous Peoples", "European settler colonialism in North America & Australia, Gold Rush & resistance.", "Treaties and land laws displaced Native populations into reservations."),
                ch("Ch 07 Paths to Modernisation", "Meiji Restoration in Japan; Qing collapse, Sun Yat-sen & CCP/Mao in China.", "Japan industrialized rapidly under 'Fukoku Kyohei'; China followed revolutionary path."),
            ],
            "Geography": [
                ch("Ch 01 Geography as a Discipline", "Physical vs human geography, spatial synthesis, GIS & remote sensing.", "Geography integrates natural sciences and social sciences spatially."),
                ch("Ch 02 Origin & Interior of the Earth", "Big Bang, seismic waves (P & S waves), crust-mantle-core & plate tectonics.", "S-waves cannot travel through liquid outer core, proving its liquid state."),
                ch("Ch 03 Geomorphic Processes & Landforms", "Endogenic & exogenic forces, weathering, erosion by rivers, glaciers, wind & waves.", "Meanders, ox-bow lakes & deltas form in mature and old river stages."),
                ch("Ch 04 Composition, Structure & Solar Radiation", "Troposphere to exosphere, insolation, heat budget, pressure belts & winds.", "Troposphere holds ~75% of atmospheric mass and all weather phenomena."),
                ch("Ch 05 Water in the Atmosphere & Oceans", "Humidity, condensation, clouds, ocean salinity, tides, waves & ocean currents.", "Warm currents raise coastal temperatures; cold currents promote aridity."),
                ch("Ch 06 India Physical Environment - Physiography & Drainage", "Indian tectonic collision, Himalayan vs Peninsular drainage, river basins.", "Indus, Ganga & Brahmaputra form vast alluvial Indo-Gangetic plains."),
                ch("Ch 07 India Climate, Natural Vegetation & Hazards", "Monsoon mechanism, forest types, soil conservation & natural disaster mitigation.", "Alluvial, black regur, red/yellow & laterite soils shape regional crops."),
            ],
            "Political Science": [
                ch("Ch 01 Constitution - Why and How", "Functions of a constitution, Constituent Assembly debates, borrowed provisions & authority.", "Constitution coordinates diverse society and limits arbitrary state power."),
                ch("Ch 02 Rights in the Indian Constitution", "Fundamental Rights vs Directive Principles (DPSP), writs (Habeas Corpus to Quo Warranto).", "Kesavananda Bharati (1973) established the Basic Structure Doctrine."),
                ch("Ch 03 Election and Representation", "FPTP vs Proportional Representation, reserved seats, Election Commission independence.", "FPTP favors stable majorities; PR ensures proportional vote-to-seat share."),
                ch("Ch 04 Executive, Legislature & Judiciary", "Parliamentary system, President/PM roles, bicameral Parliament & judicial independence.", "Council of Ministers is collectively responsible to the Lok Sabha."),
                ch("Ch 05 Federalism & Local Governments", "Union/State/Concurrent lists, 73rd & 74th Constitutional Amendments (Panchayati Raj).", "73rd Amendment mandated 3-tier Panchayats and 1/3rd reservation for women."),
                ch("Ch 06 Political Theory - Freedom & Equality", "Negative vs positive liberty, Mill's harm principle, equality of opportunity.", "Freedom requires absence of external constraints plus conditions for growth."),
                ch("Ch 07 Social Justice & Rights", "Rawls' Veil of Ignorance, proportionate justice, human rights & duties.", "Rawls prioritizes protecting the worst-off when designing fair rules."),
                ch("Ch 08 Citizenship, Nationalism & Secularism", "Inclusive citizenship, civic nationalism, Indian vs Western models of secularism.", "Indian secularism practices principled distance & equal protection of all faiths."),
                ch("Ch 09 Constitution as a Living Document", "Amendment procedure (Article 368), flexibility vs rigidity, judicial interpretation.", "Special majority + state ratification required for federal amendments."),
            ],
            "English": [
                ch("Ch 01 Hornbill Prose - Portrait of a Lady & We're Not Afraid to Die", "Generational bond & resilience at sea; narrative detail and character contrasts.", "Highlight emotional transition from companionship to quiet acceptance."),
                ch("Ch 02 Hornbill Prose - Discovering Tut, Adventure & Silk Road", "Archaeology & CT forensics, parallel worlds physics, Tibetan pilgrimage.", "Connect historical/scientific evidence to central narrative themes."),
                ch("Ch 03 Hornbill Poetry Collection", "A Photograph, Laburnum Top, Voice of the Rain, Childhood, Father to Son.", "Analyze nostalgia, personification, imagery & generation gap."),
                ch("Ch 04 Snapshots Supplementary Reader", "Summer of Beautiful White Horse, Address, Mother's Day, Birth, Tale of Melon City.", "Focus on honesty, post-war grief, family respect & political satire."),
                ch("Ch 05 Writing - Note Making, Poster, Speech & Debate", "Heading/sub-heading indentation, abbreviations key, persuasive speech structure.", "Note-making needs title, numbered outline, key box, and <= 80-word summary."),
                ch("Ch 06 Grammar - Clauses, Tenses & Sentence Transformation", "Noun/adjective/adverb clauses, gap filling & sentence reordering.", "Preserve tense consistency and subject-verb agreement."),
            ],
        },
        "formula_subjects": ["Mathematics", "Physics", "Chemistry", "Accountancy", "Economics", "Computer Science"],
        "paper_subjects": ["Mathematics", "Physics", "Chemistry", "Biology", "Computer Science", "Accountancy", "Business Studies", "Economics", "History", "Geography", "Political Science", "English"],
    },
    "12th": {
        "class_level": "Class 12",
        "notes_folders": {
            "Mathematics": [
                ch("Ch 01 Relations and Functions", "Reflexive, symmetric, transitive & equivalence relations; one-one, onto & bijective functions.", "Equivalence relation partitions set A into disjoint equivalence classes."),
                ch("Ch 02 Inverse Trigonometric Functions", "Principal value branches, domain/range restrictions & basic inverse properties.", "sin^-1(x) in [-pi/2, pi/2]; cos^-1(x) in [0, pi]; tan^-1(x) in (-pi/2, pi/2)."),
                ch("Ch 03 Matrices", "Matrix operations, transpose, symmetric & skew-symmetric matrices, invertible matrices.", "(AB)^T = B^T A^T; Every square matrix = (1/2)(A+A^T) + (1/2)(A-A^T)."),
                ch("Ch 04 Determinants", "Properties, area of triangle, minors, cofactors, adjoint, inverse & system AX = B.", "A(adj A) = |A|I; A^(-1) = adj(A)/|A| when |A| != 0."),
                ch("Ch 05 Continuity and Differentiability", "Continuity, chain rule, implicit/logarithmic differentiation, second-order derivatives.", "d/dx(a^x) = a^x ln(a); d/dx(tan^-1 x) = 1/(1+x^2)."),
                ch("Ch 06 Application of Derivatives", "Rate of change, increasing/decreasing functions, maxima & minima (1st/2nd derivative test).", "Local min if f'(c)=0 and f''(c)>0; local max if f'(c)=0 and f''(c)<0."),
                ch("Ch 07 Integrals", "Substitution, partial fractions, integration by parts, definite integrals & King's property.", "int(0..a) f(x)dx = int(0..a) f(a-x)dx; int e^x(f(x)+f'(x))dx = e^x f(x) + C."),
                ch("Ch 08 Application of Integrals", "Area under simple curves, area bounded by lines, circles, parabolas & ellipses.", "Area between y=f(x) and x-axis on [a,b] = int(a..b) |f(x)| dx."),
                ch("Ch 09 Differential Equations", "Order & degree, variable separable, homogeneous DE & linear DE dy/dx + Py = Q.", "Integrating Factor IF = e^(int P dx); y*(IF) = int(Q * IF dx) + C."),
                ch("Ch 10 Vector Algebra", "Position vectors, section formula, dot product (projection) & cross product (area).", "a.b = |a||b|cos(theta); |a x b| = |a||b|sin(theta) = area of parallelogram."),
                ch("Ch 11 Three Dimensional Geometry", "Direction cosines/ratios, Cartesian & vector line equations, shortest distance between skew lines.", "l^2+m^2+n^2=1; SD = |(a2-a1).(b1 x b2)| / |b1 x b2|."),
                ch("Ch 12 Linear Programming", "Feasible region, corner-point method, bounded & unbounded optimization.", "Optimal value of linear objective Z = ax+by occurs at a corner point."),
                ch("Ch 13 Probability", "Conditional probability, multiplication theorem, independent events, Bayes' theorem.", "P(A|B) = P(A int B)/P(B); Bayes: P(E_i|A) = P(E_i)P(A|E_i) / sum P(E_j)P(A|E_j)."),
            ],
            "Physics": [
                ch("Ch 01 Electric Charges and Fields", "Coulomb's law, electric field lines, dipole torque, electric flux & Gauss's law.", "Phi = q_enclosed / epsilon_0; E_dipole_axial = 2kp/r^3; tau = p x E."),
                ch("Ch 02 Electrostatic Potential and Capacitance", "Equipotential surfaces, dipole potential, parallel plate capacitor with dielectric, energy stored.", "V = kq/r; C = K*epsilon_0*A/d; U = (1/2)C*V^2."),
                ch("Ch 03 Current Electricity", "Drift velocity, Ohm's law, resistivity, Kirchhoff's laws, Wheatstone bridge & internal resistance.", "I = n*e*A*v_d; V = E - I*r; Balanced bridge R1/R2 = R3/R4."),
                ch("Ch 04 Moving Charges and Magnetism", "Biot-Savart law, Ampere's circuital law, Lorentz force, moving coil galvanometer.", "F = q(v x B); B_circular_center = mu_0*I/(2R); B_solenoid = mu_0*n*I."),
                ch("Ch 05 Magnetism and Matter", "Bar magnet as dipole, Gauss's law for magnetism, diamagnetic, paramagnetic & ferromagnetic.", "chi_m > 0 small (para), chi_m < 0 (dia), chi_m >> 1 (ferro); Curie's law."),
                ch("Ch 06 Electromagnetic Induction", "Faraday's laws, Lenz's law, motional EMF, self & mutual inductance, AC generator.", "e = -d(Phi)/dt; Motional EMF = B*l*v; Energy in inductor U = (1/2)L*I^2."),
                ch("Ch 07 Alternating Current", "RMS values, LCR series circuit, phasor diagram, resonance, power factor & transformers.", "Z = sqrt(R^2 + (X_L - X_C)^2); f_resonance = 1/(2*pi*sqrt(LC)); P = V_rms*I_rms*cos(phi)."),
                ch("Ch 08 Electromagnetic Waves", "Displacement current, Maxwell's equations concept, EM spectrum properties & uses.", "c = 1/sqrt(mu_0*epsilon_0) = E_0/B_0; transverse waves carrying momentum."),
                ch("Ch 09 Ray Optics and Optical Instruments", "Mirror/lens formulas, total internal reflection, prism deviation, compound microscope & telescope.", "1/f = 1/v - 1/u; 1/f = (n-1)(1/R1 - 1/R2); sin(i_c) = 1/n."),
                ch("Ch 10 Wave Optics", "Huygens' principle, Young's double slit interference, single-slit diffraction & fringe width.", "beta = lambda*D/d; Central diffraction max angular width = 2*lambda/a."),
                ch("Ch 11 Dual Nature of Radiation and Matter", "Photoelectric effect, Einstein's photoelectric equation, stopping potential & de Broglie waves.", "h*nu = phi_0 + e*V_0; lambda = h/p = 1.227/sqrt(V) nm for electrons."),
                ch("Ch 12 Atoms", "Rutherford scattering, Bohr's postulates, hydrogen spectral series & quantized energy.", "E_n = -13.6 / n^2 eV; r_n = 0.529 * n^2 A."),
                ch("Ch 13 Nuclei", "Mass defect, binding energy per nucleon, nuclear fission & fusion, nuclear force.", "Delta E = (Delta m)*c^2 (1 u = 931.5 MeV); Fe-56 near peak BE/nucleon (~8.8 MeV)."),
                ch("Ch 14 Semiconductor Electronics", "Intrinsic & extrinsic semiconductors, p-n junction diode, half/full-wave rectifiers.", "Forward bias narrows depletion layer; reverse bias widens it."),
            ],
            "Chemistry": [
                ch("Ch 01 Solutions", "Concentration terms, Henry's law, Raoult's law, ideal/non-ideal solutions & colligative properties.", "Delta T_b = i*K_b*m; Delta T_f = i*K_f*m; Osmotic pressure pi = i*C*R*T."),
                ch("Ch 02 Electrochemistry", "Nernst equation, standard EMF, Kohlrausch's law, Faraday's electrolysis & fuel cells.", "E = E0 - (0.0591/n)log10(Q) at 298 K; Delta G0 = -n*F*E0."),
                ch("Ch 03 Chemical Kinetics", "Rate law, order vs molecularity, integrated 0th/1st order kinetics, half-life & Arrhenius.", "t_(1/2) (1st order) = 0.693/k; k = A * exp(-E_a / RT)."),
                ch("Ch 04 The d and f Block Elements", "Transition metal oxidation states, catalytic activity, KMnO4/K2Cr2O7 & lanthanoid contraction.", "Poor shielding by 4f electrons causes steady decrease in lanthanoid radii."),
                ch("Ch 05 Coordination Compounds", "Werner's theory, IUPAC naming, isomerism, VBT & Crystal Field Splitting (CFT).", "Strong field ligands (CN-, CO) pair electrons (low spin); weak ligands give high spin."),
                ch("Ch 06 Haloalkanes and Haloarenes", "SN1 vs SN2 mechanisms, stereochemical inversion/racemisation & aryl halide reactivity.", "SN2: concerted backside inversion (1 deg > 2 deg > 3 deg); SN1: carbocation (3 deg > 2 deg > 1 deg)."),
                ch("Ch 07 Alcohols, Phenols and Ethers", "Acidity of phenols, Lucas test, Kolbe's & Reimer-Tiemann reactions, Williamson ether synthesis.", "Williamson synthesis works best with primary alkyl halide + alkoxide."),
                ch("Ch 08 Aldehydes, Ketones and Carboxylic Acids", "Nucleophilic addition, Tollens'/Fehling's tests, Aldol & Cannizzaro reactions, acidity.", "Aldol requires alpha-H; Cannizzaro occurs for aldehydes without alpha-H."),
                ch("Ch 09 Amines", "Basicity trends in gas vs aqueous phase, Hinsberg test, diazonium salts & Sandmeyer.", "In aqueous solution: (C2H5)2NH > (C2H5)3N > C2H5NH2 > NH3."),
                ch("Ch 10 Biomolecules", "Glucose/fructose structure, glycosidic/peptide bonds, protein denaturation, vitamins & DNA/RNA.", "DNA has A-T, G-C base pairing with deoxyribose; RNA has A-U with ribose."),
            ],
            "Biology": [
                ch("Ch 01 Sexual Reproduction in Flowering Plants", "Microsporogenesis, megasporogenesis, pollination, double fertilization & endosperm.", "Syngamy -> diploid zygote (2n); Triple fusion -> triploid PEN (3n)."),
                ch("Ch 02 Human Reproduction", "Gametogenesis, menstrual cycle hormones (FSH, LH, estrogen, progesterone), fertilization & placenta.", "LH surge at day ~14 triggers ovulation; hCG maintains corpus luteum."),
                ch("Ch 03 Reproductive Health", "Contraceptive methods, STIs, amniocentesis regulation & ART (IVF, ZIFT, GIFT, ICSI).", "Oral pills inhibit ovulation/implantation; copper IUDs suppress sperm motility."),
                ch("Ch 04 Principles of Inheritance and Variation", "Mendel's laws, incomplete/co-dominance, sex determination, pedigree & chromosomal disorders.", "Down syndrome = trisomy 21; Turner = XO (45); Klinefelter = XXY (47)."),
                ch("Ch 05 Molecular Basis of Inheritance", "DNA double helix, semi-conservative replication, transcription, genetic code, Lac operon & HGP.", "5' -> 3' synthesis by DNA polymerase; Lac operon is inducible negative regulation."),
                ch("Ch 06 Evolution", "Origin of life, Darwin's natural selection, Hardy-Weinberg equilibrium & human evolution.", "p^2 + 2pq + q^2 = 1; deviations indicate evolutionary forces at work."),
                ch("Ch 07 Human Health and Disease", "Pathogens (typhoid, malaria, AIDS), innate vs acquired immunity, vaccines & cancer.", "HIV targets helper T-lymphocytes (CD4+), weakening cell-mediated immunity."),
                ch("Ch 08 Microbes in Human Welfare", "Microbes in household food, antibiotics, sewage treatment (BOD), biogas & biocontrol.", "Higher BOD indicates greater organic pollution in wastewater."),
                ch("Ch 09 Biotechnology - Principles and Processes", "Restriction endonucleases, gel electrophoresis, PCR amplification, cloning vectors & bioreactors.", "PCR steps: Denaturation (~94 C) -> Annealing -> Extension (Taq polymerase)."),
                ch("Ch 10 Biotechnology and its Applications", "Bt cotton (Cry genes), RNAi pest resistance, recombinant insulin & ADA gene therapy.", "Humulin uses separate A & B chains linked by disulphide bonds."),
                ch("Ch 11 Organisms and Populations", "Population attributes, age pyramids, exponential vs logistic growth & species interactions.", "Verhulst-Pearl logistic growth: dN/dt = rN((K - N)/K)."),
                ch("Ch 12 Ecosystem", "Productivity (GPP, NPP), decomposition, 10% energy flow law & ecological pyramids.", "NPP = GPP - R; Pyramid of energy is always upright."),
                ch("Ch 13 Biodiversity and Conservation", "Species-area relationship, Rivet Popper hypothesis, in-situ vs ex-situ conservation.", "log S = log C + Z log A (Z typically 0.1 to 0.2)."),
            ],
            "Computer Science": [
                ch("Ch 01 Exception and File Handling in Python", "try-except-else-finally, text/binary/CSV files, with open(), pickle.dump/load.", "Always use 'with open(...) as f:' for automatic resource cleanup."),
                ch("Ch 02 Stack and Queue Data Structures", "LIFO Stack (push, pop, peek) using Python lists & infix/postfix applications.", "Stack overflow/underflow checks prevent invalid pop on empty list."),
                ch("Ch 03 Searching and Sorting Concepts", "Linear vs binary search, bubble/selection/insertion sort time complexity.", "Binary search requires sorted array and runs in O(log n) time."),
                ch("Ch 04 Database Concepts and SQL", "Relational model, keys, DDL/DML, SELECT, WHERE, GROUP BY, HAVING & JOINs.", "WHERE filters rows before grouping; HAVING filters groups after GROUP BY."),
                ch("Ch 05 Interface Python with SQL", "mysql.connector/sqlite3 connection, cursor, parameterized queries & commit().", "Always use parameterized placeholders (%s / ?) to prevent SQL injection."),
                ch("Ch 06 Computer Networks & Data Communication", "LAN/MAN/WAN, topologies, TCP/IP, HTTP/HTTPS/SMTP/FTP, switches, routers & security.", "Routers connect distinct networks by IP; switches forward frames by MAC."),
            ],
            "Accountancy": [
                ch("Ch 01 Accounting for Partnership - Fundamentals", "Partnership Deed, P&L Appropriation A/c, fixed vs fluctuating capital & interest on drawings.", "Absence of Deed: equal profit sharing, 6% p.a. interest on partner's loan."),
                ch("Ch 02 Goodwill & Reconstitution (Admission/Retirement/Death)", "Average/Super/Capitalisation goodwill methods, sacrificing/gaining ratio & revaluation.", "Sacrificing Ratio = Old Share - New Share; Gaining Ratio = New - Old."),
                ch("Ch 03 Dissolution of a Partnership Firm", "Realisation Account, settlement of liabilities & partner capital accounts.", "Transfer assets/external liabilities at book value to Realisation A/c."),
                ch("Ch 04 Accounting for Share Capital", "Issue at par/premium, calls-in-arrears, pro-rata allotment, forfeiture & reissue.", "Capital Reserve = Forfeited amount on reissued shares - discount on reissue."),
                ch("Ch 05 Issue of Debentures", "Issue for cash/consideration other than cash, collateral security & redemption terms.", "Loss on issue of debentures is written off via Securities Premium / Statement of P&L."),
                ch("Ch 06 Financial Statements & Ratio Analysis", "Schedule III Balance Sheet, Comparative/Common-size statements & Liquidity/Solvency/Profitability ratios.", "Current Ratio ideal 2:1; Debt-Equity Ratio measures long-term solvency."),
                ch("Ch 07 Cash Flow Statement (AS-3 Revised)", "Operating (indirect method), Investing & Financing cash flows.", "Add non-cash depreciation & loss on sale back to Net Profit before Tax."),
            ],
            "Business Studies": [
                ch("Ch 01 Nature and Significance of Management", "Effectiveness vs efficiency, levels of management & coordination as essence.", "Effectiveness = achieving goals on time; Efficiency = minimum cost/resources."),
                ch("Ch 02 Principles of Management", "Fayol's 14 Principles (Unity of Command, Scalar Chain, Esprit de Corps) & Taylor's Scientific Management.", "Gang Plank allows direct horizontal communication in emergencies."),
                ch("Ch 03 Business Environment", "PESTL dimensions (Political, Economic, Social, Technological, Legal) & LPG reforms.", "Early environmental scanning gives first-mover advantage."),
                ch("Ch 04 Planning", "Planning process, limitations, single-use vs standing plans (objectives, policies, budgets).", "Planning is pervasive, futuristic, and provides direction for control."),
                ch("Ch 05 Organising", "Functional vs divisional structure, formal vs informal, delegation & decentralisation.", "Authority can be delegated; ultimate accountability cannot be delegated."),
                ch("Ch 06 Staffing", "Recruitment (internal/external), selection tests, training (on-the-job/vestibule) & development.", "Internal recruitment boosts morale; external brings fresh talent."),
                ch("Ch 07 Directing", "Motivation (Maslow's hierarchy), leadership styles (autocratic/democratic/laissez-faire) & communication.", "Maslow order: Physiological -> Safety -> Social -> Esteem -> Self-Actualisation."),
                ch("Ch 08 Controlling", "Control process (standards -> actual -> deviations -> corrective action) & MBE.", "Planning and controlling are inseparable twins of management."),
                ch("Ch 09 Financial Management", "Investment, financing & dividend decisions, trading on equity & working capital.", "Trading on equity increases EPS when ROI > cost of debt."),
                ch("Ch 10 Financial Markets", "Money market vs Capital market, primary/secondary (Stock Exchange) & SEBI functions.", "SEBI performs protective, regulatory & developmental functions."),
                ch("Ch 11 Marketing Management", "Marketing philosophies, 4Ps (Product, Price, Place, Promotion), branding & labelling.", "Societal marketing balances customer satisfaction with public welfare."),
                ch("Ch 12 Consumer Protection", "Consumer Protection Act 2019: 6 rights, 3-tier redressal (District/State/National).", "District <= 50L, State > 50L..2Cr, National > 2Cr (CPA 2019 limits)."),
            ],
            "Economics": [
                ch("Ch 01 National Income and Related Aggregates", "Circular flow, GDP/GNP/NDP/NNP at MP & FC, Value Added, Income & Expenditure methods.", "NNP_FC = GDP_MP - Depreciation + NFIA - Net Indirect Taxes."),
                ch("Ch 02 Money and Banking", "Functions of money, money multiplier (1/LRR), Central Bank (RBI) credit control tools.", "Repo rate, CRR, SLR & Open Market Operations regulate money supply."),
                ch("Ch 03 Determination of Income and Employment", "AD = C + I, MPC + MPS = 1, Investment Multiplier k = 1/(1-MPC), inflationary/deflationary gap.", "Equilibrium when AD = AS (or ex-ante S = ex-ante I)."),
                ch("Ch 04 Government Budget and the Economy", "Revenue vs Capital receipts/expenditure, Revenue/Fiscal/Primary deficits.", "Fiscal Deficit = Total Exp - Total Receipts excluding borrowings; Primary = FD - Interest."),
                ch("Ch 05 Balance of Payments & Foreign Exchange", "Current vs Capital account, autonomous vs accommodating items, flexible vs fixed exchange.", "Devaluation/depreciation makes exports cheaper and imports costlier."),
                ch("Ch 06 Indian Economy on Eve of Independence & 1950-1990", "Colonial stagnation, Five-Year Plans, Green Revolution & IPR 1956.", "Plans prioritized growth, modernisation, self-reliance & equity."),
                ch("Ch 07 Economic Reforms Since 1991 (LPG)", "Liberalisation, Privatisation, Globalisation, GST & demonetisation impact.", "1991 reforms abolished industrial licensing and opened foreign investment."),
                ch("Ch 08 Human Capital, Rural Development & Employment", "Education/health investment, agricultural credit/marketing, informalisation of workforce.", "NABARD coordinates rural agricultural credit institutions."),
                ch("Ch 09 Environment & Sustainable Development & India-China-Pak", "Carrying capacity, sustainable development strategies, comparative HDI/GDP indicators.", "Development that meets present needs without compromising future generations."),
            ],
            "History": [
                ch("Ch 01 Bricks, Beads and Bones (Harappan Civilisation)", "Town planning, Great Bath, drainage, seals, trade & reasons for decline.", "Standardized 1:2:4 brick ratio and grid-patterned urban streets."),
                ch("Ch 02 Kings, Farmers and Towns", "Mahajanapadas, Mauryan Empire (Ashoka's Dhamma), Gupta land grants & inscriptions.", "James Prinsep deciphered Brahmi and Kharosthi scripts in 1838."),
                ch("Ch 03 Kinship, Caste and Class", "Mahabharata critical edition, patriliny, varna/jati rules & textual traditions.", "Compare normative Dharmashastra rules with diverse social practices."),
                ch("Ch 04 Thinkers, Beliefs and Buildings", "Vedic sacrifice, Jainism, Buddhism, Sanchi Stupa architecture & Puranic Hinduism.", "Stupa components: Anda, Harmika, Yashti, Toranas (gateways)."),
                ch("Ch 05 Through the Eyes of Travellers", "Al-Biruni (Kitab-ul-Hind), Ibn Battuta (Rihla) & Francois Bernier accounts.", "Contrast indigenous vs European traveller perspectives on society & state."),
                ch("Ch 06 Bhakti-Sufi Traditions", "Alvars/Nayanars, Virashaivas, Kabir, Guru Nanak, Mirabai & Chishti Sufism.", "Vernacular poetry made devotion accessible across caste and gender."),
                ch("Ch 07 An Imperial Capital - Vijayanagara", "Hampi ruins, Krishnadeva Raya, Amara-Nayaka military-revenue system & temples.", "Hydraulic tanks and fortified agricultural zones sustained Vijayanagara."),
                ch("Ch 08 Peasants, Zamindars and the State", "Ain-i-Akbari, Khud-kashta/Pahi-kashta peasants, panchayats & Mughal revenue.", "Zabt system measured land & fixed cash revenue assessments."),
                ch("Ch 09 Colonialism and the Countryside", "Permanent Settlement (1793), Santhal rebellion, Deccan Riots & Ryotwari.", "Sunset Law auctioned defaulting zamindars' estates in Bengal."),
                ch("Ch 10 Rebels and the Raj (1857)", "Causes, key centers (Meerut, Delhi, Kanpur, Lucknow, Jhansi) & Azamgarh Proclamation.", "Unity across communities & greased cartridges sparked widespread revolt."),
                ch("Ch 11 Mahatma Gandhi and the Nationalist Movement", "Champaran, Non-Cooperation, Dandi Salt March (1930) & Quit India (1942).", "Mass satyagraha transformed nationalism into a broad popular movement."),
                ch("Ch 12 Framing the Constitution", "Objectives Resolution, separate electorates debate, language & center-state powers.", "Dr. B.R. Ambedkar chaired the Drafting Committee."),
            ],
            "Geography": [
                ch("Ch 01 Human Geography - Nature and Scope", "Environmental determinism, possibilism & neo-determinism (Griffith Taylor).", "Stop-and-go determinism balances nature's limits with human technology."),
                ch("Ch 02 World Population & Human Development", "Population density, Demographic Transition Theory, HDI pillars (Health, Education, Income).", "HDI created by Mahbub-ul-Haq & Amartya Sen measures capability expansion."),
                ch("Ch 03 Primary, Secondary & Tertiary Activities", "Pastoralism, plantation agriculture, Weber industrial location, quaternary/quinary services.", "KPO & R&D form high-knowledge quaternary and quinary decision sectors."),
                ch("Ch 04 Transport, Communication & International Trade", "Trans-continental railways, Suez & Panama canals, WTO & port classifications.", "Entrepot ports act as collection centers for re-exporting goods."),
                ch("Ch 05 India - Population, Migration & Human Settlements", "Density disparities, 4-phase population growth, rural vs urban settlement patterns.", "Clustered, semi-clustered, hamleted & dispersed rural settlements."),
                ch("Ch 06 India - Land, Water, Minerals & Planning", "Cropping seasons, watershed management, iron/coal/renewable energy & NITI Aayog.", "Indira Gandhi Canal Command Area illustrates sustainable target-area planning."),
                ch("Ch 07 India - Transport, Trade & Environmental Issues", "Golden Quadrilateral, Konkan Railway, major seaports & air/water pollution control.", "Inland Waterways NW-1 (Allahabad-Haldia) reduces freight energy cost."),
            ],
            "Political Science": [
                ch("Ch 01 The End of Bipolarity", "Soviet system, Gorbachev's Perestroika/Glasnost, 1991 disintegration & Shock Therapy.", "Russia inherited USSR's UNSC permanent seat after 1991."),
                ch("Ch 02 Contemporary Centres of Power", "European Union, ASEAN (Bangkok Declaration 1967), China's rise & India-China relations.", "ASEAN Way stresses informal, non-confrontationist consensus building."),
                ch("Ch 03 Contemporary South Asia & International Organisations", "SAARC, India's neighbors, UN Security Council reform & specialized agencies.", "UNSC permanent 5 hold veto power; India advocates expanded representation."),
                ch("Ch 04 Security, Environment & Globalisation", "Traditional vs non-traditional security, Kyoto/Paris climate justice & cultural/economic impacts.", "Common but Differentiated Responsibilities (CBDR) guides climate treaties."),
                ch("Ch 05 Challenges of Nation Building & One-Party Dominance", "Partition, integration of Princely States (Sardar Patel), States Reorganisation (1956) & early elections.", "Linguistic reorganization strengthened rather than weakened Indian unity."),
                ch("Ch 06 Planned Development & India's External Relations", "Bombay Plan, Planning Commission, Non-Aligned Movement (NAM) & Panchsheel.", "NAM preserved strategic autonomy during Cold War bipolarity."),
                ch("Ch 07 Crisis of Democratic Order & Regional Aspirations", "1975 Emergency, Shah Commission, Punjab/Northeast accords & coalition politics.", "44th Amendment added safeguards against arbitrary internal Emergency."),
                ch("Ch 08 Recent Developments in Indian Politics", "Post-1989 coalition era, Mandal Commission, economic consensus & NDA/UPA transitions.", "Coalition politics amplified regional parties' voice at the Union level."),
                ch("Ch 09 Revision - Case Studies & Cartoon Interpretation", "Analyzing NCERT political cartoons, timelines & map-based questions.", "Link every cartoon/map question to exact year, leader, and treaty."),
                ch("Ch 10 Revision - Assertion-Reasoning & Passage Questions", "High-yield AR logic practice across Contemporary World & Politics in India.", "Verify both Assertion and Reason independently before checking causation."),
                ch("Ch 11 Revision - Comparative Cold War & Post-Cold War", "Bipolar vs multipolar order, IMF/WTO roles & India's Indo-Pacific diplomacy.", "Use concrete treaties and institutional dates in 6-mark answers."),
                ch("Ch 12 Revision - Full Syllabus Assertion & Map Drill", "Consolidated map identification (states, treaties, summits) & timeline checklist.", "Review 1947-2024 landmark constitutional & geopolitical dates."),
            ],
            "English": [
                ch("Ch 01 Flamingo Prose - Last Lesson, Lost Spring & Deep Water", "Linguistic identity (M. Hamel), child labor (Saheb/Mukesh) & conquering fear (Douglas).", "Contrast external compulsion with internal resilience in 5-mark answers."),
                ch("Ch 02 Flamingo Prose - Rattrap, Indigo & Poets and Pancakes", "Compassion transforming cynicism, Gandhi's Champaran satyagraha & studio satire.", "Connect Champaran to self-reliance as a turning point in freedom struggle."),
                ch("Ch 03 Flamingo Prose - The Interview & Going Places", "Media ethics, Umberto Eco's 'interstices' & adolescent daydreaming (Sophie).", "Cite Eco's concept of using empty time spaces productively."),
                ch("Ch 04 Flamingo Poetry Collection", "My Mother at Sixty-Six, Keeping Quiet, Thing of Beauty, Roadside Stand, Aunt Jennifer.", "Explain poetic devices: simile, anaphora, transferred epithet & imagery."),
                ch("Ch 05 Vistas Supplementary Reader", "Third Level, Tiger King, Journey to End of Earth, Enemy, On the Face of It, Memories of Childhood.", "Focus on moral courage (Dr. Sadao), ecological urgency & anti-discrimination."),
                ch("Ch 06 Writing - Notice, Invitation, Formal Letter & Report/Article", "Boxed Notice (50 words), formal/informal replies, job application & newspaper report.", "Include bio-data enclosure for job applications; past tense for reports."),
            ],
        },
        "formula_subjects": ["Mathematics", "Physics", "Chemistry", "Accountancy", "Economics", "Computer Science"],
        "paper_subjects": ["Mathematics", "Physics", "Chemistry", "Biology", "Computer Science", "Accountancy", "Business Studies", "Economics", "History", "Geography", "Political Science", "English"],
    },
}


def sanitize_filename(name: str) -> str:
    clean = re.sub(r"[^a-zA-Z0-9\s\-_&()]", "", name).strip()
    return re.sub(r"\s+", "_", clean) + ".pdf"


def resolve_subject_for_db(folder_key: str) -> str:
    r"""Ensure DB `subject` satisfies ^[a-zA-Z0-9\s\-&()]{2,50}$."""
    if "/" in folder_key:
        return folder_key.split("/")[0]
    return folder_key


def make_chapter_pdf(class_label: str, subject: str, folder_label: str, chapter: tuple[str, str, str], mode: str) -> bytes:
    title, focus, rule = chapter
    if mode == "qa":
        sections = [
            ("1. Chapter Scope & Exam Weightage Focus", [
                f"- Topic Overview: {focus}",
                f"- Core Formula / Principle: {rule}",
            ]),
            ("2. Practice Questions (Short & Long Answer)", [
                f"Q1 (1M): State the defining principle or formula covered in {title}.",
                f"Q2 (2M): Explain with an example: {focus.split(',')[0]}.",
                f"Q3 (3M): Apply '{rule.split(';')[0]}' to solve a standard NCERT textbook problem.",
                f"Q4 (4M Case-Based): Analyze a real-world scenario applying concepts from {title}.",
                f"Q5 (5M): Derive or critically explain the key relationship in {title} and list common exam pitfalls.",
            ]),
            ("3. Quick Answer Key & Marking Hints", [
                f"- Ans Q1: Quote exact NCERT definition/statement: {rule}",
                f"- Ans Q2: Highlight key terms ({focus}) with proper units/symbols or textual evidence.",
                "- Ans Q3-Q5: Show step-by-step substitution, labeled diagram/equation, and conclude clearly.",
            ]),
        ]
        pdf_title = f"{title} - Practice QA"
    elif mode == "formula":
        sections = [
            ("1. High-Yield Concepts & Formula Reference", [
                f"- Focus Area: {focus}",
                f"- Key Formulas / Rules: {rule}",
            ]),
            ("2. Rapid Last-Minute Revision Checklist", [
                "- Verify SI units, sign conventions, and standard NCERT definitions before numericals.",
                "- Double-check boundary conditions, exceptions, and diagram labels.",
                "- Prioritize high-weightage derivations and standard solved examples.",
            ]),
        ]
        pdf_title = title
    elif mode in ("practice", "pyq"):
        sections = [
            ("1. Paper Pattern & Blueprint", [
                f"- Coverage: Full {class_label} {subject} NCERT Syllabus ({focus}).",
                "- Section A: 20 Objective / Assertion-Reason Questions (1 Mark each).",
                "- Section B: 5 Very Short Answer Questions (2 Marks each).",
                "- Section C: 6 Short Answer Questions (3 Marks each).",
                "- Section D: 4 Long Answer Questions (5 Marks each) & Section E: 3 Case-Based (4 Marks each).",
            ]),
            ("2. Representative High-Frequency Questions", [
                f"1. Explain key fundamentals: {focus}",
                f"2. Apply core rule/formula: {rule}",
                "3. Solve multi-step application/case-study questions with neat justification.",
                "4. Compare two core concepts with structured tabular differences.",
                "5. Attempt timed 3-hour simulation without reference notes.",
            ]),
            ("3. Marking Scheme Guidelines", [
                "- Award step-marks for formula statement, substitution, diagram/map, and final unit.",
            ]),
        ]
        pdf_title = title
    else:
        sections = [
            ("1. Chapter Overview & Learning Objectives", [
                f"- Core Syllabus Topics: {focus}",
                "- Designed for fast conceptual clarity and board/school exam readiness.",
            ]),
            ("2. Key Formulas, Principles & Rules", [
                f"- Essential Takeaway: {rule}",
                "- Always connect definitions back to NCERT examples and standard notation.",
            ]),
            ("3. Quick Check Questions", [
                f"1. Summarize the main mechanism/idea behind {title}.",
                f"2. Write and verify: {rule.split(';')[0]}.",
                "3. Practice 3 NCERT exercise problems and review edge cases.",
            ]),
        ]
        pdf_title = title

    return build_pdf_bytes(class_label, subject, folder_label, pdf_title, sections)


def storage_upload(remote_path: str, pdf_bytes: bytes) -> bool:
    url = f"{SUPABASE_URL}/storage/v1/object/{BUCKET}/{quote(remote_path, safe='/')}"
    headers = {
        "Content-Type": "application/pdf",
        "x-upsert": "true",
    }
    for attempt in range(1, 4):
        try:
            resp = get_http().post(url, data=pdf_bytes, headers=headers, timeout=120)
            if resp.status_code in (200, 201):
                return True
            if resp.status_code >= 500 and attempt < 3:
                time.sleep(attempt * 1.5)
                continue
            print(f"UP ERR {remote_path}: {resp.status_code} {resp.text[:160]}")
            return False
        except requests.RequestException as exc:
            if attempt < 3:
                time.sleep(attempt * 2.0)
                continue
            print(f"UP EXC {remote_path}: {exc}")
            return False
    return False


def fetch_existing_db_paths() -> dict[str, str]:
    existing: dict[str, str] = {}
    offset = 0
    while True:
        url = f"{SUPABASE_URL}/rest/v1/study_materials?select=id,file_path&file_path=not.is.null&limit=1000&offset={offset}"
        resp = HTTP.get(url, timeout=30)
        resp.raise_for_status()
        rows = resp.json()
        if not rows:
            break
        for row in rows:
            if row.get("file_path"):
                existing[row["file_path"]] = row["id"]
        if len(rows) < 1000:
            break
        offset += 1000
    return existing


def upsert_db_batch(rows: list[dict], existing_map: dict[str, str]) -> int:
    if not rows:
        return 0
    synced = 0
    for i in range(0, len(rows), 50):
        chunk = rows[i:i + 50]
        r = get_http().post(
            f"{SUPABASE_URL}/rest/v1/study_materials?on_conflict=file_path",
            json=chunk,
            headers={"Prefer": "resolution=merge-duplicates,return=minimal"},
            timeout=45,
        )
        if r.status_code in (200, 201, 204):
            synced += len(chunk)
        else:
            print(f"UPSERT ERR chunk {i}: {r.status_code} {r.text[:180]}")
    return synced


def build_db_row(remote_path: str, title: str, class_level: str, subject: str, material_type: str, size_bytes: int, description: str) -> dict:
    public_url = f"{SUPABASE_URL}/storage/v1/object/public/{BUCKET}/{quote(remote_path, safe='/')}"
    return {
        "title": title[:120],
        "class_level": class_level,
        "subject": subject,
        "material_type": material_type,
        "description": description[:240],
        "file_path": remote_path,
        "file_url": public_url,
        "file_size_bytes": size_bytes,
        "file_type": "application/pdf",
        "uploader_id": ADMIN_USER_ID,
        "uploader_email": ADMIN_EMAIL,
        "uploader_name": "NeuroSync Vault",
        "status": "approved",
        "approval_status": "approved",
    }


def strip_hash_suffix(filename: str) -> str:
    return re.sub(r"_[a-z0-9]{6}\.pdf$", ".pdf", filename, flags=re.IGNORECASE)


def gather_local_class10_jobs() -> list[tuple[str, bytes, dict]]:
    jobs = []
    if not LOCAL_CLASS10_DIR.exists():
        return jobs

    mappings = [
        ("Science/Biology/Chapterwise question answer", "10th/Notes/Science/Chapter Wise Questions/Biology", "Science", "Question Paper", None),
        ("Science/Chemistry/chapterwise question answer", "10th/Notes/Science/Chapter Wise Questions/Chemistry", "Science", "Question Paper", None),
        ("Science/Physics/Chapterwise Question answer", "10th/Notes/Science/Chapter Wise Questions/Physics", "Science", "Question Paper", None),
        ("Social science/Geography/Notes", "10th/Notes/Social Science/Geography", "Social Science", "Notes", ("Resources_", "Water_")),
        ("Social science/History/Notes", "10th/Notes/Social Science/History", "Social Science", "Notes", None),
        ("Science/Question paper", "10th/Pyq's", "General Studies", "PYQ", None),
        ("Science/Sample paper", "10th/Practice Paper", "General Studies", "Practice Paper", None),
    ]

    for rel_local, remote_dir, subject, mat_type, prefixes in mappings:
        local_dir = LOCAL_CLASS10_DIR / rel_local
        if not local_dir.exists():
            continue
        for pdf_file in sorted(local_dir.glob("*.pdf")):
            if prefixes and not pdf_file.name.startswith(prefixes):
                continue
            clean_name = strip_hash_suffix(pdf_file.name)
            remote_path = f"{remote_dir}/{clean_name}"
            data = pdf_file.read_bytes()
            if len(data) > 10485760:
                print(f"SKIP >10MB: {remote_path}")
                continue
            title = re.sub(r"[_-]+", " ", Path(clean_name).stem).strip()
            row = build_db_row(
                remote_path,
                title,
                "Class 10",
                subject,
                mat_type,
                len(data),
                f"Class 10 {subject} — {mat_type} study resource.",
            )
            jobs.append((remote_path, data, row))
    return jobs


def gather_generated_jobs() -> list[tuple[str, bytes, dict]]:
    jobs = []
    for storage_root, spec in CURRICULUM.items():
        class_level = spec["class_level"]

        for folder_key, chapters in spec["notes_folders"].items():
            subject = resolve_subject_for_db(folder_key)
            is_cwq = "Chapter Wise Questions" in folder_key
            mat_type = "Question Paper" if is_cwq else "Notes"
            mode = "qa" if is_cwq else "notes"
            base_remote = f"{storage_root}/Notes/{folder_key}"

            for chap in chapters:
                fname = sanitize_filename(chap[0])
                remote_path = f"{base_remote}/{fname}"
                pdf_bytes = make_chapter_pdf(class_level, subject, mat_type, chap, mode)
                row = build_db_row(
                    remote_path,
                    chap[0],
                    class_level,
                    subject,
                    mat_type,
                    len(pdf_bytes),
                    chap[1],
                )
                jobs.append((remote_path, pdf_bytes, row))

                # Also generate Chapter Wise Questions subfolder
                if not is_cwq:
                    if "/" not in folder_key:
                        qa_path = f"{storage_root}/Notes/{folder_key}/Chapter Wise Questions/{sanitize_filename(chap[0] + ' Practice QA')}"
                    elif folder_key.startswith("Science/"):
                        sub_branch = folder_key.split("/", 1)[1]
                        qa_path = f"{storage_root}/Notes/Science/Chapter Wise Questions/{sub_branch}/{sanitize_filename(chap[0] + ' Practice QA')}"
                    else:
                        qa_path = None

                    if qa_path:
                        qa_bytes = make_chapter_pdf(class_level, subject, "Chapter Wise Questions", chap, "qa")
                        qa_row = build_db_row(
                            qa_path,
                            f"{chap[0]} - Practice QA",
                            class_level,
                            subject,
                            "Question Paper",
                            len(qa_bytes),
                            f"Chapter-wise practice questions and answer hints for {chap[0]}.",
                        )
                        jobs.append((qa_path, qa_bytes, qa_row))

        # Formula Sheets
        for f_subj in spec["formula_subjects"]:
            db_subj = "Science" if "&" in f_subj else f_subj
            title = f"{class_level} {f_subj} Master Formula & Concept Sheet"
            remote_path = f"{storage_root}/Formula Sheets/{sanitize_filename(title)}"
            chap = ch(
                title,
                f"Consolidated formulas, theorems, laws, and rapid-recall tables for {class_level} {f_subj}.",
                "Review definitions, SI units, standard values, and core equations before tests.",
            )
            pdf_bytes = make_chapter_pdf(class_level, db_subj, "Formula Sheets", chap, "formula")
            row = build_db_row(remote_path, title, class_level, db_subj, "Reference", len(pdf_bytes), chap[1])
            jobs.append((remote_path, pdf_bytes, row))

        # Practice Papers & PYQ Packs
        for p_subj in spec["paper_subjects"]:
            prac_title = f"{class_level} {p_subj} Full Syllabus Practice Paper"
            prac_path = f"{storage_root}/Practice Paper/{sanitize_filename(prac_title)}"
            prac_chap = ch(
                prac_title,
                f"Complete CBSE-pattern {class_level} {p_subj} sample test paper with section blueprint.",
                "Timed 3-hour mock assessment across objective, case-based, and long-answer questions.",
            )
            prac_bytes = make_chapter_pdf(class_level, p_subj, "Practice Paper", prac_chap, "practice")
            jobs.append((
                prac_path,
                prac_bytes,
                build_db_row(prac_path, prac_title, class_level, p_subj, "Practice Paper", len(prac_bytes), prac_chap[1]),
            ))

            pyq_title = f"{class_level} {p_subj} Previous Year & High-Yield Question Bank"
            pyq_path = f"{storage_root}/Pyq's/{sanitize_filename(pyq_title)}"
            pyq_chap = ch(
                pyq_title,
                f"Frequently tested board & annual exam questions for {class_level} {p_subj}.",
                "Includes marking-scheme hints, common pitfalls, and high-weightage concepts.",
            )
            pyq_bytes = make_chapter_pdf(class_level, p_subj, "PYQ Archive", pyq_chap, "pyq")
            jobs.append((
                pyq_path,
                pyq_bytes,
                build_db_row(pyq_path, pyq_title, class_level, p_subj, "PYQ", len(pyq_bytes), pyq_chap[1]),
            ))

    return jobs


def reconcile_existing_storage_db(existing_map: dict[str, str]) -> int:
    """Ensure pre-existing 10th/ Storage PDFs (Maths/Science/SST) have matching approved DB rows."""
    prefixes_to_scan = [
        ("10th/Notes/Maths", "Mathematics", "Notes"),
        ("10th/Notes/Science/Biology", "Science", "Notes"),
        ("10th/Notes/Science/Chemistry", "Science", "Notes"),
        ("10th/Notes/Science/Physics", "Science", "Notes"),
        ("10th/Notes/Science/Chapter Wise Questions", "Science", "Question Paper"),
        ("10th/Notes/Social Science/Civics", "Social Science", "Notes"),
        ("10th/Notes/Social Science/Economics", "Social Science", "Notes"),
        ("10th/Notes/Social Science/Geography", "Social Science", "Notes"),
    ]
    rows_to_sync = []
    for prefix, subject, mat_type in prefixes_to_scan:
        r = HTTP.post(
            f"{SUPABASE_URL}/storage/v1/object/list/{BUCKET}",
            json={"prefix": prefix, "limit": 100},
            timeout=30,
        )
        if r.status_code != 200:
            continue
        for item in r.json():
            name = item.get("name", "")
            if not name.lower().endswith(".pdf"):
                continue
            remote_path = f"{prefix}/{name}"
            if remote_path in existing_map:
                continue
            title = re.sub(r"[_-]+", " ", Path(name).stem).replace("  ", " ").strip()
            size = int((item.get("metadata") or {}).get("size") or 0)
            rows_to_sync.append(build_db_row(
                remote_path,
                title,
                "Class 10",
                subject,
                mat_type,
                size,
                f"Class 10 {subject} — {mat_type} study module.",
            ))
    if rows_to_sync:
        return upsert_db_batch(rows_to_sync, existing_map)
    return 0


def main() -> None:
    print("Fetching existing study_materials records...")
    existing_map = fetch_existing_db_paths()
    print(f"Existing DB records with file_path: {len(existing_map)}")

    # Clean up stray placeholder in 11th/
    HTTP.delete(
        f"{SUPABASE_URL}/storage/v1/object/{BUCKET}",
        json={"prefixes": ["11th/Untitled folder/.emptyFolderPlaceholder"]},
        timeout=20,
    )

    local_jobs = gather_local_class10_jobs()
    gen_jobs = gather_generated_jobs()
    pending_local = [j for j in local_jobs if j[0] not in existing_map]
    pending_gen = [j for j in gen_jobs if j[0] not in existing_map]
    print(f"Prepared {len(pending_local)} pending local PDFs + {len(pending_gen)} pending generated PDFs.")

    succeeded_rows: list[dict] = []
    failed_count = 0

    def run_upload(job: tuple[str, bytes, dict]):
        remote_path, data, row = job
        ok = storage_upload(remote_path, data)
        return ok, row

    def process_pool(jobs: list, workers: int, label: str):
        nonlocal failed_count
        if not jobs:
            return
        pending_db: list[dict] = []
        with ThreadPoolExecutor(max_workers=workers) as pool:
            futures = [pool.submit(run_upload, j) for j in jobs]
            for idx, fut in enumerate(as_completed(futures), start=1):
                ok, row = fut.result()
                if ok:
                    succeeded_rows.append(row)
                    pending_db.append(row)
                    if len(pending_db) >= 50:
                        upsert_db_batch(pending_db, existing_map)
                        pending_db.clear()
                else:
                    failed_count += 1
                if idx % 50 == 0 or idx == len(jobs):
                    print(f"[{label}] progress: {idx}/{len(jobs)} (ok={len(succeeded_rows)}, fail={failed_count})")
        if pending_db:
            upsert_db_batch(pending_db, existing_map)

    if os.environ.get("VAULT_DB_ONLY") == "1":
        all_rows = [j[2] for j in (local_jobs + gen_jobs)]
        db_synced = upsert_db_batch(all_rows, existing_map)
        reconciled = reconcile_existing_storage_db(existing_map)
        print(f"DB_ONLY DONE! DB upserted={db_synced}, existing 10th reconciled={reconciled}")
        return

    process_pool(pending_local, 2, "Local-Class10")
    process_pool(pending_gen, 6, "Generated-9-12")

    reconciled = reconcile_existing_storage_db(existing_map)
    print(f"DONE! Storage uploaded={len(succeeded_rows)}, failed={failed_count}, existing 10th reconciled={reconciled}")


if __name__ == "__main__":
    main()
