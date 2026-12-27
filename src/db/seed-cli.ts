import { getDb, closeDb } from './database.js';
import { seedDatabase } from './seed.js';

const db = getDb();
const res = seedDatabase(db);
console.log(
  `Seeded ${res.restaurantsSeeded} restaurants, ${res.dishesSeeded} dishes, and ${res.demoUsersSeeded} new demo users.`
);
closeDb();
