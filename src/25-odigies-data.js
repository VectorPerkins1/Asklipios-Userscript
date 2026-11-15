(function () {
    'use strict';

    const A = window.Asklipios;
    A.data = A.data || {};

    // Γραπτές οδηγίες ιατρού (accountability text instructions) — factory
    // templates. Each entry is { notes, instructions: [{ text, time, timesPerDay, repeatDays }] }.
    // time: "HH:MM" or null. User overrides live in the ODIGIES_TEMPLATES local
    // data section (registry) and are editable from the "Πρότυπα" editor in the
    // accountability panel. These are conservative orthopaedic starters — edit
    // them to match your own practice.
    A.data.ODIGIES_TEMPLATES = {
        'Καθημερινός έλεγχος': {
            notes: null,
            instructions: [
                { text: 'Έλεγχος ζωτικών σημείων (Α/Π, SPO2, θερμοκρασία)', time: null, timesPerDay: 1, repeatDays: 1 },
                { text: 'Έλεγχος τομής/συρραπτικής: διαρροή, εκκρίσεις, αιμάτωμα, οίδημα', time: null, timesPerDay: 1, repeatDays: 1 },
                { text: 'Προφύλαξη δερματικών διαβροχών: αναποδόσεις, μετακινήσεις', time: null, timesPerDay: 1, repeatDays: 1 },
                { text: 'Κινητοποίηση και άσκηση σύμφωνα με το αναμνηστικό/πρωτόκολλο', time: null, timesPerDay: 1, repeatDays: 1 }
            ]
        },
        'Ποστάτητική': {
            notes: 'Τακτική μετά από χειρουργείο',
            instructions: [
                { text: 'Παρακολούθηση αιμορραγίας από την χειρουργική τομή', time: null, timesPerDay: 1, repeatDays: 1 },
                { text: 'Έλεγχος αίσθησης, αγγειακής παροχής και κίνησης στο οπερασμένο άκρο (CIRC)', time: null, timesPerDay: 1, repeatDays: 1 },
                { text: 'Κρύες επιθετήσεις 20 λεπτά', time: null, timesPerDay: 3, repeatDays: 1 },
                { text: 'Ανύψωση του οπερασμένου άκρου σε 30°', time: null, timesPerDay: 1, repeatDays: 1 },
                { text: 'Μηχανική θρομβοπρόληψη: κάλτσες συμπίεσης', time: null, timesPerDay: 1, repeatDays: 1 }
            ]
        },
        'Προς εξάτμιση': {
            notes: null,
            instructions: [
                { text: 'Κίνηση με βοηθό', time: null, timesPerDay: 1, repeatDays: 1 },
                { text: 'Έλεγχος θερμοκρασίας και ουρίας', time: null, timesPerDay: 1, repeatDays: 1 },
                { text: 'Συμπλήρωση εξεταστικού δελτίου και συνταγής φαρμάκων', time: null, timesPerDay: 1, repeatDays: 1 }
            ]
        }
    };

    console.log('Asklipios ODIGIES_TEMPLATES factory loaded:', Object.keys(A.data.ODIGIES_TEMPLATES).length, 'templates');
})();
