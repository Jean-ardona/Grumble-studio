// A small app as the Developer agent might write it, with problems on purpose:
// tiny grey text, an input with no label, no lang attribute and tiny buttons.
export const SAMPLE_APP_HTML = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Shop to-do</title>
<style>
  body { font-family: sans-serif; font-size: 11px; color: #aaaaaa; background: #ffffff; }
  button { padding: 2px 4px; font-size: 10px; }
</style>
</head>
<body>
  <h1>Shop to-do</h1>
  <input id="task" placeholder="New task">
  <button id="add">Submit</button>
  <ul id="list"><li>Order flour <button>x</button></li></ul>
  <script>
    document.querySelector("#add").addEventListener("click", () => {
      const li = document.createElement("li");
      li.textContent = document.querySelector("#task").value;
      document.querySelector("#list").append(li);
    });
  </script>
</body>
</html>`;
