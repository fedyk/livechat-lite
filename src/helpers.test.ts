import { ErrorWithType, getFileContentType, isCannedResponsesScopeError } from "./helpers.js";
import { describe, equal, test } from "./test.js";

describe("helpers", function () {
  test(getFileContentType.name, function () {
    equal(getFileContentType({
      name: "https://file.webm",
      content_type: "audio/webm",
    }), "video/webm")

    equal(getFileContentType({
      name: "https://file.mp4",
      content_type: "video/webm",
    }), "video/webm")
  })
})

test(isCannedResponsesScopeError.name, function() {
  equal(isCannedResponsesScopeError(new Error("test")), false)
  equal(isCannedResponsesScopeError(new Error("Missing scope `canned_responses--groups:ro`")), false)
  equal(isCannedResponsesScopeError(new ErrorWithType("Missing scope `canned_responses--groups:ro`", "authorization")), true)
})
