import { createCommandsView } from "./commands.js"
import { $Store, createStore } from "./store.js"
import { describe, equal, test } from "./test.js"

describe("commands", function () {
  test("Command+K and Ctrl+K open and focus the palette", async function () {
    const store = createStore({})
    $Store.setInstance(store)
    const view = createCommandsView()
    const input = view.el.querySelector("input")!
    document.body.append(view.el)

    try {
      for (const modifier of [{ metaKey: true }, { ctrlKey: true }]) {
        const options = {
          ...modifier,
          key: "k",
          cancelable: true
        }
        const shortcut = new KeyboardEvent("keydown", options)
        document.dispatchEvent(shortcut)
        await new Promise(requestAnimationFrame)
        equal(shortcut.defaultPrevented, true)
        equal(view.el.classList.contains("visible"), true)
        equal(document.activeElement, input)

        input.value = "copy"
        document.dispatchEvent(new KeyboardEvent("keydown", options))
        equal(input.value, "copy")
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))
        equal(view.el.classList.contains("visible"), false)
      }
    }
    finally {
      view.dispose()
      store.dispose()
    }
  })

  test("leaves typing, other shortcuts and dialogs alone", function () {
    const store = createStore({})
    $Store.setInstance(store)
    const view = createCommandsView()

    function checkIgnored(options: KeyboardEventInit) {
      const event = new KeyboardEvent("keydown", {
        key: "k",
        cancelable: true,
        ...options
      })
      document.dispatchEvent(event)
      equal(event.defaultPrevented, false)
      equal(view.el.classList.contains("visible"), false)
    }

    try {
      checkIgnored({})
      checkIgnored({ ctrlKey: true, shiftKey: true })
      checkIgnored({ metaKey: true, altKey: true })
      store.dispatch({
        openModal: { type: "file-upload-modal", chatId: "one", files: [] }
      })
      checkIgnored({ ctrlKey: true })
      store.dispatch({
        openModal: null,
        mediaPreview: { kind: "image", src: "fixture.png", name: "fixture.png" }
      })
      checkIgnored({ metaKey: true })
    }
    finally {
      view.dispose()
      store.dispose()
    }
  })

  test("copies the selected account detail from filtered results", async function () {
    const store = createStore({
      credentials: {
        access_token: "",
        refresh_token: "",
        entity_id: "entity",
        account_id: "account-123",
        license_id: 456,
        organization_id: "org-789",
        expired_at: new Date(),
        scopes: new Set()
      },
      myProfile: {
        id: "agent",
        name: "Agent",
        email: "agent@example.com",
        avatar: "",
        permission: "normal",
        routing_status: "offline"
      }
    })
    $Store.setInstance(store)

    const view = createCommandsView()
    const input = view.el.querySelector("input")!
    const writes: string[] = []
    const original = Object.getOwnPropertyDescriptor(navigator, "clipboard")

    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        async writeText(value: string) {
          writes.push(value)
        }
      }
    })

    try {
      for (const [query, title, value] of [
        ["license", "Copy License ID", "456"],
        ["organization", "Copy Organization ID", "org-789"],
        ["account id", "Copy my account ID", "account-123"],
        ["email", "Copy my account email", "agent@example.com"]
      ]) {
        view.show()
        input.value = query
        input.dispatchEvent(new Event("input"))
        equal(view.el.querySelector(".command-item.active")?.textContent, title)
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }))
        await new Promise(requestAnimationFrame)
        equal(writes.length, 1)
        equal(writes.pop(), value)
        equal(view.el.classList.contains("visible"), false)
      }

      view.show()
      input.value = "account"
      input.dispatchEvent(new Event("input"))
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown" }))
      const active = view.el.querySelector<HTMLElement>(".command-item.active")!
      equal(active.textContent, "Copy my account email")
      active.click()
      await new Promise(requestAnimationFrame)
      equal(writes.pop(), "agent@example.com")
    }
    finally {
      if (original) {
        Object.defineProperty(navigator, "clipboard", original)
      }
      else {
        Reflect.deleteProperty(navigator, "clipboard")
      }

      view.dispose()
      store.dispose()
    }
  })

  test("only offers copy commands for available values", function () {
    const store = createStore({})
    $Store.setInstance(store)
    const view = createCommandsView()

    try {
      view.show()
      equal(view.el.textContent?.includes("Copy"), false)
      store.dispatch({ license: { id: 123 } })
      view.show()
      equal(view.el.textContent?.includes("Copy License ID"), true)
    }
    finally {
      view.dispose()
      store.dispose()
    }
  })
})
