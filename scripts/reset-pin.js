// PIN dimenticato: cancella il PIN principale, tutte le sessioni e i blocchi. I PIN ospite restano.
// Si lancia sul server dell'app (anche con l'app accesa): npm run reset-pin. Alla prossima apertura l'app chiede un PIN nuovo.
const accesso = require('../src/accesso');
const { db } = require('../src/db');

accesso.reset();
db.close();
console.log('PIN reimpostato: apri l\'app e crea un PIN nuovo. Tutti i dispositivi dovranno reinserirlo.');
