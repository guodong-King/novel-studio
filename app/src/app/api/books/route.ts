import { createBook } from "../../../lib/store/books";
import { apiError, inputText, jsonBody } from "../../../lib/http";

export async function POST(request: Request) {
  try {
    const b = await jsonBody(request);
    const id = await createBook({ id: inputText(b.id, ""), title: inputText(b.title, ""),
      genre: inputText(b.genre, ""), premise: inputText(b.premise, "") });
    return Response.json({ id }, { status: 201 });
  } catch (error) { return apiError(error); }
}
