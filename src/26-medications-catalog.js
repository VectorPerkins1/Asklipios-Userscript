(function () {
    'use strict';
    const A = window.Asklipios;
    A.data = A.data || {};
    A.data.MEDICATION_CATALOG = [
  {
    "category": "Αντιπηκτικά",
    "name": "Eliquis",
    "active": "Apixaban",
    "dose": "5 mg ή 2.5 mg",
    "frequency": "2",
    "comments": "",
    "id": "eliquis",
    "packages": []
  },
  {
    "category": "Αντιπηκτικά",
    "name": "Xarelto",
    "active": "Rivaroxaban",
    "dose": "20 mg ή 15 mg ή 2.5 mg",
    "frequency": "1 ή 2",
    "comments": "",
    "id": "xarelto",
    "packages": []
  },
  {
    "category": "Αντιπηκτικά",
    "name": "Pradaxa",
    "active": "Dabigatran",
    "dose": "150 mg ή 110 mg ή 75 mg",
    "frequency": "2 ή 1",
    "comments": "",
    "id": "pradaxa",
    "packages": []
  },
  {
    "category": "Αντιπηκτικά",
    "name": "Sintrom",
    "active": "Acenocoumarol",
    "dose": "1 mg / 2 mg / 4 mg εξατομικευμένα",
    "frequency": "1",
    "comments": "",
    "id": "sintrom",
    "packages": []
  },
  {
    "category": "Αντιαιμοπεταλιακά",
    "name": "Salospir",
    "active": "Acetylsalicylic Acid",
    "dose": "100 mg ή 75 mg ή 160 mg",
    "frequency": "1",
    "comments": "",
    "id": "salospir",
    "packages": []
  },
  {
    "category": "Αντιαιμοπεταλιακά",
    "name": "Plavix",
    "active": "Clopidogrel",
    "dose": "75 mg",
    "frequency": "1",
    "comments": "",
    "id": "plavix",
    "packages": []
  },
  {
    "category": "Αντιαιμοπεταλιακά",
    "name": "DuoPlavin",
    "active": "Clopidogrel + Aspirin",
    "dose": "75 mg / 75 mg ή 75 mg / 100 mg",
    "frequency": "1",
    "comments": "",
    "id": "duoplavin",
    "packages": []
  },
  {
    "category": "Αντιαιμοπεταλιακά",
    "name": "Brilique",
    "active": "Ticagrelor",
    "dose": "90 mg ή 60 mg",
    "frequency": "2",
    "comments": "",
    "id": "brilique",
    "packages": []
  },
  {
    "category": "Αντιυπερτασικά",
    "name": "Renitec",
    "active": "Enalapril",
    "dose": "5 mg / 10 mg / 20 mg",
    "frequency": "1",
    "comments": "",
    "id": "renitec",
    "packages": []
  },
  {
    "category": "Αντιυπερτασικά",
    "name": "Coversyl",
    "active": "Perindopril",
    "dose": "5 mg ή 10 mg ή 2.5 mg",
    "frequency": "1",
    "comments": "",
    "id": "coversyl",
    "packages": []
  },
  {
    "category": "Αντιυπερτασικά",
    "name": "Triatec",
    "active": "Ramipril",
    "dose": "2.5 mg / 5 mg / 10 mg",
    "frequency": "1 ή 2",
    "comments": "",
    "id": "triatec",
    "packages": []
  },
  {
    "category": "Αντιυπερτασικά",
    "name": "Cozaar",
    "active": "Losartan",
    "dose": "50 mg ή 100 mg",
    "frequency": "1",
    "comments": "",
    "id": "cozaar",
    "packages": []
  },
  {
    "category": "Αντιυπερτασικά",
    "name": "Diovan",
    "active": "Valsartan",
    "dose": "80 mg / 160 mg / 320 mg",
    "frequency": "1",
    "comments": "",
    "id": "diovan",
    "packages": []
  },
  {
    "category": "Αντιυπερτασικά",
    "name": "Aprovel",
    "active": "Irbesartan",
    "dose": "150 mg ή 300 mg",
    "frequency": "1",
    "comments": "",
    "id": "aprovel",
    "packages": []
  },
  {
    "category": "Αντιυπερτασικά",
    "name": "Micardis",
    "active": "Telmisartan",
    "dose": "40 mg ή 80 mg",
    "frequency": "1",
    "comments": "",
    "id": "micardis",
    "packages": []
  },
  {
    "category": "Αντιυπερτασικά",
    "name": "Norvasc",
    "active": "Amlodipine",
    "dose": "5 mg ή 10 mg",
    "frequency": "1",
    "comments": "",
    "id": "norvasc",
    "packages": []
  },
  {
    "category": "Αντιυπερτασικά",
    "name": "Adalat",
    "active": "Nifedipine",
    "dose": "30 mg ή 60 mg",
    "frequency": "1",
    "comments": "",
    "id": "adalat",
    "packages": []
  },
  {
    "category": "Αντιυπερτασικά",
    "name": "Concor",
    "active": "Bisoprolol",
    "dose": "5 mg ή 10 mg",
    "frequency": "1",
    "comments": "",
    "id": "concor",
    "packages": []
  },
  {
    "category": "Αντιυπερτασικά",
    "name": "Lasix",
    "active": "Furosemide",
    "dose": "40 mg ή 20 mg",
    "frequency": "1 ή 2",
    "comments": "",
    "id": "lasix",
    "packages": []
  },
  {
    "category": "Αντιυπερτασικά",
    "name": "Fludex",
    "active": "Indapamide",
    "dose": "1.5 mg ή 2.5 mg",
    "frequency": "1",
    "comments": "",
    "id": "fludex",
    "packages": []
  },
  {
    "category": "Αντιυπερτασικά",
    "name": "Coveram",
    "active": "Perindopril + Amlodipine",
    "dose": "5 mg / 5 mg ή 10 mg / 5 mg",
    "frequency": "1",
    "comments": "",
    "id": "coveram",
    "packages": []
  },
  {
    "category": "Αντιυπερτασικά",
    "name": "Exforge",
    "active": "Valsartan + Amlodipine",
    "dose": "5 mg / 80 mg ή 5 mg / 160 mg",
    "frequency": "1",
    "comments": "",
    "id": "exforge",
    "packages": []
  },
  {
    "category": "Αντιυπερτασικά",
    "name": "Co-Renitec",
    "active": "Enalapril + HCTZ",
    "dose": "20 mg / 12.5 mg",
    "frequency": "1",
    "comments": "",
    "id": "co-renitec",
    "packages": []
  },
  {
    "category": "Σακχαροδιαβητικά",
    "name": "Glucophage",
    "active": "Metformin",
    "dose": "500 mg / 850 mg / 1000 mg",
    "frequency": "2 έως 3",
    "comments": "",
    "id": "glucophage",
    "packages": []
  },
  {
    "category": "Σακχαροδιαβητικά",
    "name": "Glucofree",
    "active": "Metformin",
    "dose": "500 mg / 850 mg / 1000 mg",
    "frequency": "2 έως 3",
    "comments": "",
    "id": "glucofree",
    "packages": []
  },
  {
    "category": "Σακχαροδιαβητικά",
    "name": "Diamicron MR",
    "active": "Gliclazide",
    "dose": "30 mg ή 60 mg",
    "frequency": "1",
    "comments": "",
    "id": "diamicron mr",
    "packages": []
  },
  {
    "category": "Σακχαροδιαβητικά",
    "name": "Amaryl",
    "active": "Glimepiride",
    "dose": "1 mg έως 4 mg",
    "frequency": "1",
    "comments": "",
    "id": "amaryl",
    "packages": []
  },
  {
    "category": "Σακχαροδιαβητικά",
    "name": "Januvia",
    "active": "Sitagliptin",
    "dose": "100 mg ή 50 mg ή 25 mg",
    "frequency": "1",
    "comments": "",
    "id": "januvia",
    "packages": []
  },
  {
    "category": "Σακχαροδιαβητικά",
    "name": "Galvus",
    "active": "Vildagliptin",
    "dose": "50 mg",
    "frequency": "1 ή 2",
    "comments": "",
    "id": "galvus",
    "packages": []
  },
  {
    "category": "Σακχαροδιαβητικά",
    "name": "Jardiance",
    "active": "Empagliflozin",
    "dose": "10 mg ή 25 mg",
    "frequency": "1",
    "comments": "",
    "id": "jardiance",
    "packages": []
  },
  {
    "category": "Σακχαροδιαβητικά",
    "name": "Forxiga",
    "active": "Dapagliflozin",
    "dose": "10 mg",
    "frequency": "1",
    "comments": "",
    "id": "forxiga",
    "packages": []
  },
  {
    "category": "ΔΛΔ",
    "name": "Lipitor",
    "active": "Atorvastatin",
    "dose": "10 mg έως 80 mg",
    "frequency": "1",
    "comments": "",
    "id": "lipitor",
    "packages": []
  },
  {
    "category": "ΔΛΔ",
    "name": "Zocor",
    "active": "Simvastatin",
    "dose": "10 mg έως 40 mg",
    "frequency": "1",
    "comments": "",
    "id": "zocor",
    "packages": []
  },
  {
    "category": "ΔΛΔ",
    "name": "Crestor",
    "active": "Rosuvastatin",
    "dose": "5 mg έως 20 mg",
    "frequency": "1",
    "comments": "",
    "id": "crestor",
    "packages": []
  },
  {
    "category": "ΔΛΔ",
    "name": "Ezetrol",
    "active": "Ezetimibe",
    "dose": "10 mg",
    "frequency": "1",
    "comments": "",
    "id": "ezetrol",
    "packages": []
  },
  {
    "category": "ΔΛΔ",
    "name": "Liptruzet",
    "active": "Atorvastatin + Ezetimibe",
    "dose": "10 mg / 10 mg ή 10 mg / 20 mg",
    "frequency": "1",
    "comments": "",
    "id": "liptruzet",
    "packages": []
  },
  {
    "category": "Άλλα",
    "name": "T4 / Thyrohormone",
    "active": "Levothyroxine",
    "dose": "50 mcg έως 200 mcg",
    "frequency": "1",
    "comments": "",
    "id": "t4 / thyrohormone",
    "packages": []
  },
  {
    "category": "Άλλα",
    "name": "Xanax",
    "active": "Alprazolam",
    "dose": "0.25 mg ή 0.5 mg",
    "frequency": "2 ή 3",
    "comments": "",
    "id": "xanax",
    "packages": []
  },
  {
    "category": "Άλλα",
    "name": "Nexium",
    "active": "Esomeprazole",
    "dose": "20 mg ή 40 mg",
    "frequency": "1",
    "comments": "",
    "id": "nexium",
    "packages": []
  },
  {
    "category": "Άλλα",
    "name": "Losec",
    "active": "Omeprazole",
    "dose": "20 mg",
    "frequency": "1",
    "comments": "",
    "id": "losec",
    "packages": []
  },
  {
    "category": "Άλλα",
    "name": "Controloc",
    "active": "Pantoprazole",
    "dose": "20 mg ή 40 mg",
    "frequency": "1",
    "comments": "",
    "id": "controloc",
    "packages": []
  },
  {
    "category": "Άλλα",
    "name": "Depon",
    "active": "Paracetamol",
    "dose": "500 mg ή 1000 mg",
    "frequency": "έως 4",
    "comments": "",
    "id": "depon",
    "packages": []
  },
  {
    "category": "Άλλα",
    "name": "Brufen",
    "active": "Ibuprofen",
    "dose": "200 mg έως 600 mg",
    "frequency": "3 ή 4",
    "comments": "",
    "id": "brufen",
    "packages": []
  },
  {
    "category": "Άλλα",
    "name": "Voltaren",
    "active": "Diclofenac",
    "dose": "25 mg έως 75 mg",
    "frequency": "2 ή 3",
    "comments": "",
    "id": "voltaren",
    "packages": []
  },
  {
    "category": "Άλλα",
    "name": "Tramal",
    "active": "Tramadol",
    "dose": "50 mg ή 100 mg",
    "frequency": "2",
    "comments": "",
    "id": "tramal",
    "packages": []
  },
  {
    "category": "Άλλα",
    "name": "Zoloft",
    "active": "Sertraline",
    "dose": "50 mg έως 200 mg",
    "frequency": "1",
    "comments": "",
    "id": "zoloft",
    "packages": []
  },
  {
    "category": "Άλλα",
    "name": "Seroxat",
    "active": "Paroxetine",
    "dose": "20 mg",
    "frequency": "1",
    "comments": "",
    "id": "seroxat",
    "packages": []
  },
  {
    "category": "Άλλα",
    "name": "Amoxil",
    "active": "Amoxicillin",
    "dose": "500 mg ή 1 g",
    "frequency": "3 ή 2",
    "comments": "",
    "id": "amoxil",
    "packages": []
  },
  {
    "category": "πακέτο ΤΕΠ",
    "name": "Apotel",
    "active": "Ceftriaxone",
    "dose": "1 gr (IV)",
    "frequency": "3",
    "comments": "",
    "id": "apotel",
    "packages": [
      "tep",
      "regular"
    ]
  },
  {
    "category": "πακέτο ΤΕΠ",
    "name": "Tramal IV",
    "active": "Tramadol",
    "dose": "50 mg ή 100 mg (IV)",
    "frequency": "3",
    "comments": "επι πόνου εώς 3 φορές την ημέρα",
    "id": "tramal iv",
    "packages": [
      "tep",
      "regular"
    ]
  },
  {
    "category": "πακέτο ΤΕΠ",
    "name": "Ondasetron",
    "active": "Ondansetron",
    "dose": "4 mg (αμπούλα)",
    "frequency": "2",
    "comments": "επι ναυτίας εώς 2 φορές ανά ημέρα",
    "id": "ondasetron",
    "packages": [
      "tep",
      "regular"
    ]
  },
  {
    "category": "πακέτο ΤΕΠ",
    "name": "Lordin",
    "active": "Ranitidine",
    "dose": "40 mg",
    "frequency": "1",
    "comments": "",
    "id": "lordin",
    "packages": [
      "tep",
      "regular"
    ]
  },
  {
    "category": "πακέτο ΤΕΠ",
    "name": "L/R",
    "active": "Ringer Lactate",
    "dose": "1 lt",
    "frequency": "2",
    "comments": "",
    "id": "l/r",
    "packages": [
      "tep",
      "regular"
    ]
  },
  {
    "category": "πακέτο ΤΕΠ",
    "name": "Ιvor",
    "active": "Bemiparin sodium",
    "dose": "3,500 IU (0,2 ml)",
    "frequency": "1",
    "comments": "",
    "id": "ιvor",
    "packages": [
      "tep"
    ]
  },
  {
    "category": "πακέτο Τακτικών",
    "name": "Combogesic",
    "active": "Paracetamol",
    "dose": "500 mg",
    "frequency": "3",
    "comments": "",
    "id": "combogesic",
    "packages": [
      "regular"
    ]
  },
  {
    "category": "πακέτο Τακτικών",
    "name": "Dynastat",
    "active": "Dipyridamole",
    "dose": "40 mg",
    "frequency": "2",
    "comments": "",
    "id": "dynastat",
    "packages": [
      "regular"
    ]
  },
  {
    "category": "Αντιβιώσεις",
    "name": "Mefoxil",
    "active": "Cefoxitin",
    "dose": "2 gr",
    "frequency": "3",
    "comments": "",
    "id": "mefoxil",
    "packages": []
  },
  {
    "category": "Αντιβιώσεις",
    "name": "Briklin",
    "active": "Amikacin",
    "dose": "1 gr",
    "frequency": "1",
    "comments": "έως και 1η ΜΤΧ",
    "id": "briklin",
    "packages": []
  },
  {
    "category": "Αντιβιώσεις",
    "name": "Ciproxin",
    "active": "Ciprofloxacin",
    "dose": "400 mg",
    "frequency": "2",
    "comments": "",
    "id": "ciproxin",
    "packages": []
  },
  {
    "category": "Αντιβιώσεις",
    "name": "Dalacin",
    "active": "Clindamycin",
    "dose": "600 mg",
    "frequency": "3",
    "comments": "",
    "id": "dalacin",
    "packages": []
  },
  {
    "category": "Αντιβιώσεις",
    "name": "Zinacef",
    "active": "Cefuroxime",
    "dose": "750 mg ή 1,5 gr",
    "frequency": "3",
    "comments": "",
    "id": "zinacef",
    "packages": []
  },
  {
    "category": "Αντιβιώσεις",
    "name": "Cubicin",
    "active": "Daptomycin",
    "dose": "",
    "frequency": "",
    "comments": "",
    "id": "cubicin",
    "packages": []
  },
  {
    "category": "Αντιβιώσεις",
    "name": "Rocephin",
    "active": "Ceftriaxone",
    "dose": "",
    "frequency": "",
    "comments": "",
    "id": "rocephin",
    "packages": []
  },
  {
    "category": "Αντιβιώσεις",
    "name": "Avelox",
    "active": "Moxifloxacin",
    "dose": "",
    "frequency": "",
    "comments": "",
    "id": "avelox",
    "packages": []
  },
  {
    "category": "Αντιβιώσεις",
    "name": "Meronem",
    "active": "Meropenem",
    "dose": "",
    "frequency": "",
    "comments": "",
    "id": "meronem",
    "packages": []
  },
  {
    "category": "Αντιβιώσεις",
    "name": "Tozocin",
    "active": "Ceftaroline",
    "dose": "",
    "frequency": "",
    "comments": "",
    "id": "tozocin",
    "packages": []
  },
  {
    "category": "Αντιβιώσεις",
    "name": "Targocid",
    "active": "Colistin",
    "dose": "",
    "frequency": "",
    "comments": "",
    "id": "targocid",
    "packages": []
  },
  {
    "category": "Αντιβιώσεις",
    "name": "Voncon",
    "active": "Vancomycin",
    "dose": "",
    "frequency": "",
    "comments": "",
    "id": "voncon",
    "packages": []
  }
];
    A.data.MEDICATION_PACKAGES = {
  "tep": [
    "apotel",
    "tramal iv",
    "ondasetron",
    "lordin",
    "l/r",
    "ιvor"
  ],
  "regular": [
    "apotel",
    "tramal iv",
    "ondasetron",
    "lordin",
    "l/r",
    "combogesic",
    "dynastat"
  ]
};
    A.modules.medicationsCatalog = { loaded: true };
})();
