import { campusWeek } from "./calendar/windows.js";
import { Book } from "./visits/book.js";
import { storage } from "./visits/storage.js";
import { serverFor, listen, stop } from "./http.js";
const book = new Book(campusWeek(), storage(process.env.VISITS_DIR || ".data"));
const server = serverFor(book);
const url = await listen(server, Number(process.env.PORT || 8080));
console.log("联测通", url);
for (const event of ["SIGINT", "SIGTERM"]) {
  process.once(event, async () => {
    await stop(server);
  });
}
