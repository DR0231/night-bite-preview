/* The Night Bite: loads the active lake's "What's biting now" set while the Species page is still parsing.
   Placed right after the card, without defer, so js/biting.js (also without defer, straight after this) can fill
   the card before the filters and grid below it are parsed. Nothing below moves when the card fills.
   document.write is only safe here, during parsing. If the file fails, the card stays hidden. */
(function () {
  var id = document.documentElement.getAttribute("data-lake") || "hoover";
  if (!/^[a-z0-9]+$/.test(id)) id = "hoover";
  document.write('<script src="../js/biting/' + id + '.js"><\/script>');
})();
