import { getEarnings } from "../src/lib/earnings";
import { getReputation } from "../src/lib/reputation";

const targets = process.argv.slice(2);
const addresses =
  targets.length > 0
    ? targets
    : [
        "0xCB3295EEF74212006b124199594c7D8b22FCcB13", // worker on tasks #1,#3,#4,#5,#6
        "0xc1f8687B0177219fb7cA79A570215aA45922fBBA", // poster on tasks #1-#6
        "0x751144a17655F37A73A10f98FEa065931CadF01c", // Swarm Beta
      ];

async function main() {
  for (const addr of addresses) {
    const earnings = await getEarnings(addr);
    const reputation = await getReputation(addr);
    console.log(JSON.stringify({ address: addr, earnings, reputation }, null, 2));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
