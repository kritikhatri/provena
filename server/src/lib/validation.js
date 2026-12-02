export function validationError(res, error) {
  return res.status(400).json({
    error: "Invalid input",
    fields: error.issues.map((i) => ({ field: i.path.join("."), message: i.message })),
  });
}