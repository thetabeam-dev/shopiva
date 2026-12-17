import { backfillProductEmbeddings } from "../search/discover.js";

const indexed = await backfillProductEmbeddings(500);
console.log(`Indexed ${indexed} products.`);
process.exit(0);
