(function () {
  "use strict";
  var CR = globalThis.CR;

  function roundedRect(ctx, x, y, w, h, r) {
    var radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function drawRadar(ctx, x, y, radius) {
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = "#0e6e6a";
    ctx.lineWidth = 3;
    [0.38, 0.68, 1].forEach(function (scale) {
      ctx.beginPath();
      ctx.arc(0, 0, radius * scale, 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.fillStyle = "rgba(14, 110, 106, 0.18)";
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, radius, -1.15, -0.15);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#0e6e6a";
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  CR.drawCard = function drawCard(ctx, width, height, model) {
    ctx.fillStyle = "#f6f3ec";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#0e6e6a";
    ctx.fillRect(0, 0, 18, height);

    drawRadar(ctx, 96, 92, 28);
    ctx.fillStyle = "#1b1914";
    ctx.font = "600 28px Georgia, serif";
    ctx.textAlign = "left";
    ctx.fillText("CoolerRadar", 140, 102);

    ctx.fillStyle = "#5e584e";
    ctx.font = "600 18px Georgia, serif";
    ctx.fillText(model.partial ? "PARTIAL CHECK" : "PROFILE ORIGINALITY", 72, 230);

    var smallSample = (model.checked || 0) < 3;
    var pct = smallSample ? "—" : model.originality == null ? "—" : String(model.originality) + "%";
    ctx.fillStyle = "#1b1914";
    ctx.font = "600 128px Georgia, serif";
    ctx.fillText(pct, 72, 370);

    ctx.font = "400 32px Georgia, serif";
    var sentence = smallSample
      ? "Not enough posts checked (" + String(model.checked || 0) + ((model.checked || 0) === 1 ? " post" : " posts") + ")"
      : "Profile originality: " +
        pct +
        "  ·  Copied from you: " +
        String(model.copiedFromYou || 0) +
        (model.copiedFromYou === 1 ? " post" : " posts");
    ctx.fillText(sentence, 72, 450);

    ctx.fillStyle = "#5e584e";
    ctx.font = "400 22px Georgia, serif";
    var when = model.checkedAt ? CR.formatCardDate(model.checkedAt) : "";
    var basis = model.partial
      ? "Partial: " + String(model.checked || 0) + " of " + String(model.planned || model.checked || 0) + " checked"
      : "Based on " + String(model.checked || 0) + " text posts";
    ctx.fillText(basis + (when ? "  ·  " + when : ""), 72, 500);

    ctx.strokeStyle = "#e3dccf";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(72, 575);
    ctx.lineTo(width - 72, 575);
    ctx.stroke();

    ctx.font = "400 16px Georgia, serif";
    ctx.fillStyle = "#5e584e";
    ctx.fillText("Text similarity only. A match is not proof of copying. Not affiliated with X Corp.", 72, 620);
  };

  CR.downloadCard = function downloadCard(model) {
    var canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 675;
    var ctx = canvas.getContext("2d");
    CR.drawCard(ctx, canvas.width, canvas.height, model || {});
    canvas.toBlob(function (blob) {
      if (!blob) return;
      var url = URL.createObjectURL(blob);
      var link = document.createElement("a");
      link.href = url;
      link.download = "coolerradar-originality.png";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(function () {
        URL.revokeObjectURL(url);
      }, 1500);
    }, "image/png");
  };
})();
