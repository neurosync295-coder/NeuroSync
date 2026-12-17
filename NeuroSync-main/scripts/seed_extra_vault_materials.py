"""
NeuroSync Extra Study Materials Seeder (Classes 9, 10, 11, 12)
--------------------------------------------------------------
Adds extra high-yield study resources across all 4 classes in `study-materials`:
  - NCERT Exemplar & HOTS
  - Case Study & Assertion-Reasoning (Competency-based drills)
  - Mind Maps & One-Shot Revision
  - Syllabus & Exam Blueprint
  - Practicals & Map Work
  - Additional Mock Practice Papers (Set 02) & Solved PYQ Trends
  - Expanded Formula/Cheat Sheets for Humanities, Languages & CS/IT
  - Missing Chapter Wise Questions for 9th/10th SST, English, Hindi & IT

Reuses PDF builder & Supabase helpers from `seed_vault_materials.py`.
"""

from concurrent.futures import ThreadPoolExecutor, as_completed
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import seed_vault_materials as base  # noqa: E402


CLASS_SUBJECT_GUIDES = {
    "9th": {
        "class_level": "Class 9",
        "subjects": {
            "Mathematics": (
                "Number Systems, Polynomials, Coordinate Geometry, Euclid, Lines/Triangles, Circles, Heron's Formula, Surface Areas & Statistics",
                "Focus on proofs (congruence, midpoint theorem, cyclic quad) and surface area/volume numericals."
            ),
            "Science": (
                "Matter, Atoms & Molecules, Cell & Tissues, Motion, Force & Laws, Gravitation, Work & Energy, Sound, Food Resources",
                "Practice balanced chemical formulas, ray/motion graphs, numericals on g/KE/echo, and labeled cell diagrams."
            ),
            "Social Science": (
                "French & Russian Revolutions, Nazism, India Physiography/Drainage/Climate, Democracy & Constitution, Palampur & Food Security",
                "Link historical dates, river/mountain map locations, constitutional articles, and economic indicators."
            ),
            "English": (
                "Beehive Prose & Poetry, Moments Supplementary, Tenses/Modals/Reported Speech, Descriptive & Diary Writing",
                "Use textual quotes for 5-mark answers and strictly check verb tense shifts in indirect speech."
            ),
            "Hindi": (
                "Kshitij Gadya & Kavya, Kritika Chapters, Upsarg-Pratyay, Samas, Alankar, Vakya Bhed & Anuchhed/Patra",
                "Include kavi/lekhak context and shilp-saundarya terms when explaining poetic extracts."
            ),
            "Information Technology": (
                "Communication 7Cs, Self-Management, ICT Safety, LibreOffice Writer Styles/Mail Merge, Calc Formulas & Impress",
                "Master relative vs absolute cell references ($A$1), styles hierarchy, and cyber hygiene."
            ),
        },
        "practical_subjects": {
            "Mathematics": ("Maths Lab Activities & Proofs", "Verify algebraic identities via paper cutting, angle-sum properties, and cyclic quad theorems."),
            "Science": ("Physics, Chemistry & Biology Lab Manual", "Solutions vs colloids, melting/boiling point of ice/water, onion peel/cheek cell slides, sound reflection & Archimedes."),
            "Social Science": ("History & Geography Map Work + Disaster Project", "Locate French Revolution cities, Tropic of Cancer, mountain peaks, rivers, and national parks on outline maps."),
            "Information Technology": ("LibreOffice Practical File & Viva Guide", "Mail merge steps, Calc Subtotal/Goal Seek screenshots, and Impress master slide templates."),
        },
        "extra_formula_sheets": ["English Grammar & Poetic Devices", "Hindi Vyakaran & Alankar", "Information Technology Shortcuts"],
    },
    "10th": {
        "class_level": "Class 10",
        "subjects": {
            "Mathematics": (
                "Real Numbers, Polynomials, Linear & Quadratic Equations, AP, Triangles (BPT), Coordinate Geometry, Trigonometry, Circles, Areas, Volumes, Statistics & Probability",
                "Master BPT proof, discriminant conditions, trig identities, tangent theorems, and step-deviation/median formulas."
            ),
            "Science": (
                "Chemical Reactions, Acids/Bases, Metals, Carbon Compounds, Life Processes, Control, Reproduction, Heredity, Light, Human Eye, Electricity, Magnetism & Environment",
                "Practice balancing redox/displacement reactions, ray diagrams, Ohm's/Joule's numericals, and Mendel crosses."
            ),
            "Social Science": (
                "Nationalism in Europe & India, Print Culture, Resources, Agriculture, Water, Power Sharing, Federalism, Parties, Development, Money & Globalisation",
                "Pair timeline events with map marking (Congress sessions, dams, soil types, ports, coal/iron belts)."
            ),
            "English": (
                "First Flight Prose & Poetry, Footprints Without Feet, Modals/Determiners/Reported Speech, Formal Letters & Analytical Paragraphs",
                "Contrast themes across chapters and support analytical paragraphs with exact numerical trends."
            ),
            "Hindi": (
                "Kshitij (Surdas, Tulsidas, Prasad, Nirala, Netaji, Balgobin), Kritika, Vakya Bhed, Vachya, Pad Parichay, Alankar & Vigyapan",
                "Highlight Vachya transformation rules and 5-attribute Pad Parichay checklists."
            ),
            "Information Technology": (
                "Writer Styles/TOC/Templates, Calc Macros/Goal Seek/Solver, RDBMS Primary/Foreign Keys & SQL, Workplace Safety",
                "Practice SQL SELECT/WHERE/ORDER BY queries and Calc What-If scenario steps."
            ),
        },
        "practical_subjects": {
            "Mathematics": ("Maths Lab Activities & Viva Guide", "BPT verification, tangent length equality, probability experiments, and frustum/combined solid models."),
            "Science": ("Science Lab Manual & Viva Questions", "pH paper tests, reactivity series, stomata/binary fission slides, Ohm's law graph & prism refraction."),
            "Social Science": ("Board Map Work Master Pack (History & Geography)", "Champaran, Dandi, Amritsar, Lahore; Bhakra Nangal, Hirakud, Tarapur, Mumbai High, major ports & airports."),
            "Information Technology": ("IT 402 Practical File & SQL Viva", "Writer TOC generation, Calc Macro recording, Base table relationships & SQL query output."),
        },
        "extra_formula_sheets": ["English Grammar & Writing Formats", "Hindi Vyakaran & Pad Parichay", "Information Technology SQL & Calc"],
    },
    "11th": {
        "class_level": "Class 11",
        "subjects": {
            "Mathematics": ("Sets, Relations, Trigonometry, Complex Numbers, P&C, Binomial, Sequences, Straight Lines, Conics, 3D, Limits & Derivatives, Statistics & Probability", "Master compound angle identities, binomial general term, conic equations, and limit evaluations."),
            "Physics": ("Units, Kinematics, Laws of Motion, Work-Energy, Rotational Motion, Gravitation, Solids, Fluids, Thermal, Thermodynamics, KTG, Oscillations & Waves", "Focus on free-body diagrams, rotational inertia theorems, Bernoulli's equation, and Carnot/SHM numericals."),
            "Chemistry": ("Mole Concept, Atomic Structure, Periodicity, Chemical Bonding, Thermodynamics, Equilibrium, Redox, GOC & Hydrocarbons", "Practice limiting reagent, VSEPR/MOT bond order, Kp-Kc, buffer pH, and Markovnikov/electrophilic mechanisms."),
            "Biology": ("Living World, Classification, Plant/Animal Kingdoms, Morphology/Anatomy, Cell, Biomolecules, Cell Division, Photosynthesis, Respiration & Human Physiology", "Memorize NCERT phylum tables, C3/C4 cycles, glycolysis/Krebs ATP yield, and ECG/nephron regulation."),
            "Computer Science": ("Computer Systems, Number Systems, Boolean Logic, Python Basics, Control Flow, Functions, Strings, Lists, Tuples, Dictionaries & Cyber Ethics", "Trace slicing, mutability side-effects, dictionary frequency patterns, and De Morgan simplifications."),
            "Accountancy": ("GAAP, Journal/Ledger, Cash Books, BRS, Trial Balance & Rectification, Depreciation (SLM/WDV) & Final Accounts with Adjustments", "Double-check every Trial Balance adjustment dual effect and BRS sign logic."),
            "Business Studies": ("Business Forms, Public/Private/MNCs, Banking & Insurance, e-Business, Social Responsibility, Finance Sources, MSMEs & Trade", "Quote exact features, merits, and trade documents (Mate's Receipt, Bill of Lading, LC)."),
            "Economics": ("Statistics (Mean/Median/Mode/SD/Correlation/Index Numbers) & Microeconomics (Utility, IC, Demand Elasticity, Cost, Revenue, Equilibrium)", "Draw cleanly labeled cost/revenue curves (MC cutting AC/AVC at minimum)."),
            "History": ("Mesopotamia, Roman Empire, Nomadic Empires, Three Orders, Renaissance, Displacing Indigenous Peoples & Meiji/China Modernisation", "Structure answers chronologically with primary textual/archaeological sources."),
            "Geography": ("Earth Origin/Interior, Landforms, Atmosphere, Heat Budget, Oceans, Indian Physiography, Drainage, Monsoon & Soils", "Label tectonic plate boundaries, atmospheric circulation cells, and Indian river basins."),
            "Political Science": ("Constitution Making, Fundamental Rights & Writs, Elections, Executive/Parliament/Judiciary, Federalism, Liberty, Equality, Justice & Secularism", "Cite Articles 14-32, 73rd/74th Amendments, and Basic Structure Doctrine."),
            "English": ("Hornbill Prose & Poetry, Snapshots, Note-Making & Summary, Posters/Speeches/Debates & Clause Transformations", "Use strict Note-Making indentation, minimum 4 abbreviations in key box, and <= 80-word summary."),
        },
        "practical_subjects": {
            "Physics": ("Physics Practicals - Vernier, Screw Gauge, Spherometer & Resonance Tube", "Error propagation, least count calculations, and viva questions."),
            "Chemistry": ("Chemistry Practicals - Salt Analysis, Titration & pH Determination", "Acid/basic radical dry & wet tests, molarity calculations (M1V1 = M2V2)."),
            "Biology": ("Biology Practicals - Slide Preparation, Mitosis & Specimen Identification", "Compound microscope focusing, plasmolysis, and phylum identifying features."),
            "Computer Science": ("Python Practical Programs & Viva File (25 Solved Programs)", "Menu-driven list/dictionary/string/number-theory programs with sample outputs."),
            "Accountancy": ("Accountancy Project - Voucher Collection & Final Accounts", "Source documents, journalizing 20 transactions, ledger, trial balance & balance sheet."),
            "Geography": ("Geography Practical - Map Projections, Scale, Contours & Weather Maps", "RF conversion, cross-section profiles, and standard meteorological symbols."),
        },
        "extra_formula_sheets": ["Biology NCERT Terms & Cycles", "Business Studies Keywords & Mnemonics", "Political Science Articles & Theorists", "English Writing & Note-Making Formats"],
    },
    "12th": {
        "class_level": "Class 12",
        "subjects": {
            "Mathematics": ("Relations/Functions, Inverse Trig, Matrices, Determinants, Continuity/Diff, AOD, Integrals, AOI, Differential Eqs, Vectors, 3D, LPP & Probability", "Drill inverse matrix AX=B, maxima/minima word problems, King's property, shortest skew distance, and Bayes' theorem."),
            "Physics": ("Electrostatics, Capacitance, Current, Magnetism, EMI, AC, EM Waves, Ray/Wave Optics, Dual Nature, Atoms, Nuclei & Semiconductors", "Master Gauss's law applications, LCR phasors/resonance, lens-maker/YDSE derivations, and p-n rectifier circuits."),
            "Chemistry": ("Solutions, Electrochemistry, Kinetics, d/f Block, Coordination Compounds, Haloalkanes, Alcohols/Phenols/Ethers, Aldehydes/Ketones/Acids, Amines & Biomolecules", "Memorize named reactions (Aldol, Cannizzaro, Williamson, Reimer-Tiemann, Sandmeyer), Nernst eq & CFT splitting."),
            "Biology": ("Plant/Human Reproduction, Genetics, Molecular Basis, Evolution, Human Health, Microbes, Biotech Principles/Apps, Populations, Ecosystem & Biodiversity", "Practice Lac operon, PCR steps, pedigree analysis, logistic growth & ecological pyramids."),
            "Computer Science": ("Python Exception & File Handling (Text/Binary/CSV), Stack, Searching/Sorting, SQL Queries & JOINs, Python-SQL Interface & Networking", "Practice CSV/binary pickle operations, stack push/pop, GROUP BY/HAVING SQL & network topologies."),
            "Accountancy": ("Partnership Fundamentals, Goodwill/Admission/Retirement/Death, Dissolution, Share Capital, Debentures, Ratio Analysis & Cash Flow (AS-3)", "Verify Capital Reserve on share forfeiture reissue and Operating/Investing/Financing cash classifications."),
            "Business Studies": ("Management Principles (Fayol/Taylor), Environment, Planning, Organising, Staffing, Directing, Controlling, Finance, Markets, Marketing & CPA 2019", "Quote exact Fayol/Taylor principles and CPA 2019 pecuniary jurisdiction limits in case studies."),
            "Economics": ("National Income, Money & Banking, Income Determination/Multiplier, Govt Budget, BoP/Forex, Indian Economy 1950-1990, 1991 LPG, Human Capital & Sustainable Dev", "Practice value-added/income/expenditure GDP conversions and multiplier k = 1/(1-MPC) numericals."),
            "History": ("Harappa, Mauryas/Guptas, Mahabharata, Buddhism/Sanchi, Travellers, Bhakti-Sufi, Vijayanagara, Mughals, Colonialism, 1857, Gandhi & Constitution", "Anchor source-based answers with exact archaeological sites, inscriptions, and 1857/1930/1942 timelines."),
            "Geography": ("Human Geography Approaches, Demographic Transition, HDI, Primary-Quinary Activities, World Transport/Trade, India Population, Land/Water/Minerals & Planning", "Memorize major seaports, trans-continental railways, river-valley projects, and mineral belts."),
            "Political Science": ("End of Bipolarity, EU/ASEAN/China, South Asia, UN Reform, Security, Environment, Globalisation, Nation Building, Emergency & Coalition Era", "Link political cartoons and timeline events to treaties, summits, and constitutional amendments."),
            "English": ("Flamingo Prose & Poetry, Vistas, Notice/Invitation/Job Application/Report/Article Writing", "Stick strictly to word limits (50w Notice, 120-150w Report/Article) and quote textual imagery."),
        },
        "practical_subjects": {
            "Physics": ("Physics Practicals - Meter Bridge, Potentiometer, Convex Lens & PN Diode", "Circuit diagrams, null-point readings, graph slope calculation & viva questions."),
            "Chemistry": ("Chemistry Practicals - KMnO4 Titration, Functional Group & Salt Analysis", "End-point color change, Lassaigne/Tollens/Lucas tests, and stoichiometry."),
            "Biology": ("Biology Practicals - Pollen Germination, DNA Isolation, Quadrat & Pedigree", "Slide observations, mitotic stages, ecological adaptations & viva bank."),
            "Computer Science": ("CS Practicals - File Handling, Stack, Python-MySQL & SQL Query Lab", "20 board-pattern practical programs + SQL table output + Project synopsis template."),
            "Accountancy": ("Accountancy Project - Segment Analysis, Accounting Ratios & Cash Flow", "Ratio formulas, trend interpretation & AS-3 Cash Flow preparation checklist."),
            "Business Studies": ("Business Studies Project - Principles of Management / Marketing / Stock Exchange", "25-page CBSE project structure, questionnaire design & viva prep."),
            "Economics": ("Economics Project - RBI Policy / GST / Digital India / Micro-Macro Research", "Data collection, graphical analysis & viva-voce Q&A."),
        },
        "extra_formula_sheets": ["Biology Diagrams & Cycles Sheet", "Business Studies Case-Study Keywords", "History Dates & Sources Sheet", "Political Science Treaties & Summits", "English Writing Formats & Poetic Devices"],
    },
}


def make_extra_pdf(class_level: str, subject: str, folder_label: str, title: str, topics: str, tip: str, kind: str) -> bytes:
    if kind == "exemplar":
        sections = [
            ("1. NCERT Exemplar & HOTS Scope", [
                f"- Coverage: {topics}",
                f"- Mastery Strategy: {tip}",
            ]),
            ("2. Multi-Concept HOTS Problems", [
                f"HOTS 1: Combine two core ideas from {subject} to justify an unexpected boundary outcome.",
                "HOTS 2: Identify the hidden constraint or exception in a non-standard NCERT Exemplar question.",
                "HOTS 3: Solve an analytical multi-step numerical/case problem and verify units or textual proof.",
                "HOTS 4: Compare two competing models/theorems and state exact validity conditions.",
            ]),
            ("3. Solution Blueprint", [
                f"- Core Rule: {tip}",
                "- Always state assumptions, intermediate steps, and final justification clearly.",
            ]),
        ]
    elif kind == "case_study":
        sections = [
            ("1. CBSE Competency & Case-Based Blueprint", [
                f"- Target Syllabus: {topics}",
                "- Format: Source Passage / Data Table (4 Marks) + Assertion-Reasoning Pairs (1 Mark each).",
            ]),
            ("2. Assertion-Reasoning Drill Strategy", [
                "- Step 1: Test whether Assertion (A) is factually true independently.",
                "- Step 2: Test whether Reason (R) is factually true independently.",
                "- Step 3: Check if R directly explains WHY A holds (A because R) before choosing option (a) vs (b).",
            ]),
            ("3. Sample Case-Study Prompts", [
                f"Case A: Read the provided {class_level} {subject} scenario and extract quantitative/conceptual evidence.",
                f"Case B: Apply '{tip}' to answer sub-questions (i), (ii), and (iii) in 2-3 crisp lines each.",
            ]),
        ]
    elif kind == "mindmap":
        sections = [
            ("1. One-Shot Syllabus Map", [
                f"- Core Units Covered: {topics}",
                "- Use this sheet for 15-minute pre-exam recall across all high-weightage chapters.",
            ]),
            ("2. Common Exam Mistakes to Avoid", [
                f"- High-Yield Reminder: {tip}",
                "- Never skip SI units, diagram arrows/labels, sign conventions, or formal answer structure.",
                "- Allocate final 10 minutes of the exam strictly for verifying calculations and numbering.",
            ]),
        ]
    elif kind == "syllabus":
        sections = [
            ("1. Subject Syllabus & Exam Pattern Overview", [
                f"- Class & Subject: {class_level} {subject}",
                f"- Core Chapters/Units: {topics}",
            ]),
            ("2. Assessment Structure & Weightage Strategy", [
                "- Theory Paper: 80 Marks (or 70 Marks for Lab Sciences) across Objective, Short, Long & Case-Based sections.",
                "- Internal Assessment / Practicals: 20 Marks (or 30 Marks for Lab Sciences).",
                f"- Priority Focus: {tip}",
            ]),
        ]
    elif kind == "practical":
        sections = [
            ("1. Practical / Project / Lab Manual Scope", [
                f"- Practical Topics: {topics}",
                f"- Examiner Focus: {tip}",
            ]),
            ("2. Top Viva-Voce Questions & Precautions", [
                "1. State the exact aim, apparatus/principle, and least count (or primary data source).",
                "2. Explain two sources of systematic/random error and how to minimize them.",
                "3. Interpret the plotted graph slope/intercept or project conclusion concisely.",
                "4. Keep practical record neat with date, labeled diagrams, and verified calculations.",
            ]),
        ]
    else:
        sections = [
            ("1. Extra Reference & Practice Pack", [
                f"- Scope: {topics}",
                f"- Key Strategy: {tip}",
            ]),
            ("2. Self-Test Checklist", [
                "- Attempt all questions in timed mode, then verify step-marking against NCERT.",
            ]),
        ]

    return base.build_pdf_bytes(class_level, subject, folder_label, title, sections)


def gather_extra_jobs() -> list[tuple[str, bytes, dict]]:
    jobs: list[tuple[str, bytes, dict]] = []

    for storage_root, guide in CLASS_SUBJECT_GUIDES.items():
        class_level = guide["class_level"]

        for subject, (topics, tip) in guide["subjects"].items():
            # 1. NCERT Exemplar & HOTS
            ex_title = f"{class_level} {subject} NCERT Exemplar & HOTS Pack"
            ex_path = f"{storage_root}/NCERT Exemplar & HOTS/{base.sanitize_filename(ex_title)}"
            ex_bytes = make_extra_pdf(class_level, subject, "NCERT Exemplar & HOTS", ex_title, topics, tip, "exemplar")
            jobs.append((ex_path, ex_bytes, base.build_db_row(ex_path, ex_title, class_level, subject, "Reference", len(ex_bytes), topics)))

            # 2. Case Study & Assertion-Reasoning
            cs_title = f"{class_level} {subject} Case Study & Assertion-Reasoning"
            cs_path = f"{storage_root}/Case Study & Assertion-Reasoning/{base.sanitize_filename(cs_title)}"
            cs_bytes = make_extra_pdf(class_level, subject, "Case Study & Assertion-Reasoning", cs_title, topics, tip, "case_study")
            jobs.append((cs_path, cs_bytes, base.build_db_row(cs_path, cs_title, class_level, subject, "Question Paper", len(cs_bytes), topics)))

            # 3. Mind Maps & One-Shot Revision
            mm_title = f"{class_level} {subject} One-Shot Revision & Mind Map"
            mm_path = f"{storage_root}/Mind Maps & One-Shot Revision/{base.sanitize_filename(mm_title)}"
            mm_bytes = make_extra_pdf(class_level, subject, "Mind Maps & One-Shot Revision", mm_title, topics, tip, "mindmap")
            jobs.append((mm_path, mm_bytes, base.build_db_row(mm_path, mm_title, class_level, subject, "Notes", len(mm_bytes), topics)))

            # 4. Syllabus & Exam Blueprint
            sy_title = f"{class_level} {subject} Syllabus & Exam Blueprint"
            sy_path = f"{storage_root}/Syllabus & Exam Blueprint/{base.sanitize_filename(sy_title)}"
            sy_bytes = make_extra_pdf(class_level, subject, "Syllabus & Exam Blueprint", sy_title, topics, tip, "syllabus")
            jobs.append((sy_path, sy_bytes, base.build_db_row(sy_path, sy_title, class_level, subject, "Reference", len(sy_bytes), topics)))

            # 5. Extra Mock Practice Paper Set 02 (all classes)
            m2_title = f"{class_level} {subject} Mock Practice Paper Set 02"
            m2_path = f"{storage_root}/Practice Paper/{base.sanitize_filename(m2_title)}"
            m2_chap = base.ch(m2_title, f"Second full-length mock assessment for {class_level} {subject}: {topics}.", tip)
            m2_bytes = base.make_chapter_pdf(class_level, subject, "Practice Paper", m2_chap, "practice")
            jobs.append((m2_path, m2_bytes, base.build_db_row(m2_path, m2_title, class_level, subject, "Practice Paper", len(m2_bytes), m2_chap[1])))

            # 6. Subject-wise Solved PYQ Trends (especially helpful in Class 10 + Set 02 in 9/11/12)
            pyq_title = f"{class_level} {subject} Solved PYQ & Trend Analysis"
            pyq_path = f"{storage_root}/Pyq's/{base.sanitize_filename(pyq_title)}"
            pyq_chap = base.ch(pyq_title, f"Chapter-weightage PYQ trends for {class_level} {subject}: {topics}.", tip)
            pyq_bytes = base.make_chapter_pdf(class_level, subject, "PYQ Archive", pyq_chap, "pyq")
            jobs.append((pyq_path, pyq_bytes, base.build_db_row(pyq_path, pyq_title, class_level, subject, "PYQ", len(pyq_bytes), pyq_chap[1])))

        # 7. Practicals, Lab Manual & Map Work
        for p_subj, (p_title_suffix, p_desc) in guide["practical_subjects"].items():
            pr_title = f"{class_level} {p_title_suffix}"
            pr_path = f"{storage_root}/Practicals & Map Work/{base.sanitize_filename(pr_title)}"
            pr_bytes = make_extra_pdf(class_level, p_subj, "Practicals & Map Work", pr_title, p_desc, "Keep observations, units, and viva definitions crisp.", "practical")
            jobs.append((pr_path, pr_bytes, base.build_db_row(pr_path, pr_title, class_level, p_subj, "Reference", len(pr_bytes), p_desc)))

        # 8. Expanded Formula / Cheat Sheets
        for sheet_name in guide["extra_formula_sheets"]:
            db_subj = sheet_name.split()[0]
            if db_subj == "Business":
                db_subj = "Business Studies"
            elif db_subj == "Political":
                db_subj = "Political Science"
            elif db_subj == "Information":
                db_subj = "Information Technology"
            fs_title = f"{class_level} {sheet_name} Cheat Sheet"
            fs_path = f"{storage_root}/Formula Sheets/{base.sanitize_filename(fs_title)}"
            fs_chap = base.ch(fs_title, f"Quick-revision reference sheet for {class_level} {sheet_name}.", "Ideal for rapid 10-minute recall before assessments.")
            fs_bytes = base.make_chapter_pdf(class_level, db_subj, "Formula Sheets", fs_chap, "formula")
            jobs.append((fs_path, fs_bytes, base.build_db_row(fs_path, fs_title, class_level, db_subj, "Reference", len(fs_bytes), fs_chap[1])))

    # 9. Complete Chapter Wise Questions for 9th SST & 10th SST, English, Hindi & IT
    class10_sst_chapters = {
        "History": [
            base.ch("Ch 01 The Rise of Nationalism in Europe", "French Revolution, Bismarck, Cavour, Mazzini & Balkans nationalism.", "Trace unification of Germany (1871) and Italy (1861) with key symbols."),
            base.ch("Ch 02 Nationalism in India", "Satyagraha, Non-Cooperation, Khilafat, Civil Disobedience & Quit India.", "Link Salt March (1930) and Poona Pact (1932) to social groups' participation."),
            base.ch("Ch 03 The Making of a Global World", "Silk Routes, conquest/disease, Bretton Woods & post-war institutions.", "Explain pre-modern food/trade exchange across Asia, Europe & Americas."),
            base.ch("Ch 04 Print Culture and the Modern World", "Woodblock printing, Gutenberg press, print revolution & Indian reform debates.", "Vernacular print empowered social reformers and nationalist critique."),
        ],
        "Geography": [
            base.ch("Ch 01 Resources and Development", "Resource planning, land degradation, alluvial/black/red/laterite/arid soils.", "Regur (black) soil retains moisture and suits cotton cultivation."),
            base.ch("Ch 02 Forest and Wildlife Resources", "Biodiversity conservation, Project Tiger, reserved/protected forests & Chipko.", "Community conservation like Joint Forest Management protects habitats."),
            base.ch("Ch 03 Water Resources", "Water scarcity, multipurpose dams, Narmada Bachao & rainwater harvesting.", "Rooftop harvesting (tanka/khadin/johad) recharges groundwater sustainably."),
            base.ch("Ch 04 Agriculture", "Primitive/intensive/commercial farming, Rabi/Kharif/Zaid & Bhoodan-Gramdan.", "Kharif (rice/maize/cotton), Rabi (wheat/mustard/gram), Zaid (watermelon)."),
        ],
        "Civics": [
            base.ch("Ch 01 Power Sharing", "Belgium accommodation vs Sri Lanka majoritarianism, horizontal/vertical sharing.", "Prudential & moral reasons reduce social conflict and deepen democracy."),
            base.ch("Ch 02 Federalism", "Holding/coming together federations, Union/State/Concurrent lists & decentralisation.", "1992 amendment gave constitutional status to Panchayati Raj & Municipalities."),
            base.ch("Ch 03 Gender, Religion and Caste", "Public/private division, secularism, communalism & caste inequalities in politics.", "Secular state guarantees freedom of faith with no official state religion."),
            base.ch("Ch 04 Political Parties", "Functions, one/two/multi-party systems, national/state criteria & party reforms.", "Anti-defection law and affidavit disclosure curb money/muscle power."),
            base.ch("Ch 05 Outcomes of Democracy", "Accountable/responsive/legitimate government, economic growth & dignity.", "Democracy excels at accommodating diversity and protecting citizen dignity."),
        ],
        "Economics": [
            base.ch("Ch 01 Development", "Different developmental goals, per capita income, HDI & sustainability.", "HDI combines life expectancy, literacy/schooling & per capita GNI."),
            base.ch("Ch 02 Sectors of the Indian Economy", "Primary/secondary/tertiary, GDP contribution, disguised unemployment & MGNREGA.", "Organised sector ensures fixed hours, paid leave & job security."),
            base.ch("Ch 03 Money and Credit", "Double coincidence of wants, RBI currency, formal vs informal credit & SHGs.", "SHGs provide collateral-free microcredit to rural women borrowers."),
            base.ch("Ch 04 Globalisation and the Indian Economy", "MNC production links, trade liberalisation, WTO & fair globalisation.", "SEZs and lowered trade barriers integrated Indian markets globally."),
        ],
    }

    for sub_branch, chapters in class10_sst_chapters.items():
        for chap in chapters:
            qa_title = f"{chap[0]} - Practice QA"
            qa_path = f"10th/Notes/Social Science/Chapter Wise Questions/{sub_branch}/{base.sanitize_filename(chap[0] + ' Practice QA')}"
            qa_bytes = base.make_chapter_pdf("Class 10", "Social Science", "Chapter Wise Questions", chap, "qa")
            jobs.append((
                qa_path,
                qa_bytes,
                base.build_db_row(qa_path, qa_title, "Class 10", "Social Science", "Question Paper", len(qa_bytes), f"Chapter-wise Q&A for {chap[0]}."),
            ))

    for sr in ("9th", "10th"):
        spec = base.CURRICULUM[sr]
        class_level = spec["class_level"]
        for folder_key, chapters in spec["notes_folders"].items():
            if sr == "9th" and not (folder_key.startswith("Social Science/") or folder_key in ("English", "Hindi", "Information Technology")):
                continue
            if sr == "10th" and folder_key == "Maths/Chapter Wise Questions":
                continue

            subject = base.resolve_subject_for_db(folder_key)
            if folder_key.startswith("Social Science/"):
                sub_branch = folder_key.split("/", 1)[1]
                target_dir = f"{sr}/Notes/Social Science/Chapter Wise Questions/{sub_branch}"
            else:
                target_dir = f"{sr}/Notes/{folder_key}/Chapter Wise Questions"

            for chap in chapters:
                qa_title = f"{chap[0]} - Practice QA"
                qa_path = f"{target_dir}/{base.sanitize_filename(chap[0] + ' Practice QA')}"
                qa_bytes = base.make_chapter_pdf(class_level, subject, "Chapter Wise Questions", chap, "qa")
                jobs.append((
                    qa_path,
                    qa_bytes,
                    base.build_db_row(qa_path, qa_title, class_level, subject, "Question Paper", len(qa_bytes), f"Chapter-wise Q&A for {chap[0]}."),
                ))

    # Deduplicate by remote_path
    deduped = {}
    for remote_path, data, row in jobs:
        deduped[remote_path] = (remote_path, data, row)
    return list(deduped.values())


def main() -> None:
    print("Checking existing study_materials records...")
    existing_map = base.fetch_existing_db_paths()
    all_extra = gather_extra_jobs()
    pending = [j for j in all_extra if j[0] not in existing_map]
    print(f"Prepared {len(all_extra)} extra materials ({len(pending)} new to upload).")

    if not pending:
        print("All extra study materials are already synced.")
        return

    uploaded_rows: list[dict] = []
    failed = 0

    def run_upload(job):
        remote_path, data, row = job
        ok = base.storage_upload(remote_path, data)
        return ok, row

    with ThreadPoolExecutor(max_workers=6) as pool:
        futures = [pool.submit(run_upload, j) for j in pending]
        pending_db: list[dict] = []
        for idx, fut in enumerate(as_completed(futures), start=1):
            ok, row = fut.result()
            if ok:
                uploaded_rows.append(row)
                pending_db.append(row)
                if len(pending_db) >= 50:
                    base.upsert_db_batch(pending_db, existing_map)
                    pending_db.clear()
            else:
                failed += 1
            if idx % 50 == 0 or idx == len(pending):
                print(f"[Extra-Vault] progress: {idx}/{len(pending)} (ok={len(uploaded_rows)}, fail={failed})")
        if pending_db:
            base.upsert_db_batch(pending_db, existing_map)

    print(f"DONE! Extra materials uploaded={len(uploaded_rows)}, failed={failed}")


if __name__ == "__main__":
    main()
