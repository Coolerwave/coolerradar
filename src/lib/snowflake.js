(function () {
  "use strict";
  var CR = globalThis.CR;

  /** X snowflake epoch: 2010-11-04T01:42:54.657Z */
  CR.SNOWFLAKE_EPOCH = 1288834974657;

  /**
   * Post creation time in milliseconds.
   * timestamp = (id >> 22) + 1288834974657
   * The id must be a string or bigint. A JS number cannot hold a snowflake.
   */
  CR.snowflakeToMs = function snowflakeToMs(id) {
    var n = typeof id === "bigint" ? id : BigInt(String(id).trim());
    if (n < 0n) throw new Error("Invalid post id");
    var ms = (n >> 22n) + BigInt(CR.SNOWFLAKE_EPOCH);
    var asNumber = Number(ms);
    if (!Number.isFinite(asNumber)) throw new Error("Invalid post id");
    return asNumber;
  };
})();
