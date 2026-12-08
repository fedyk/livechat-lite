import { getChannel, getChannelLabel, type Channel } from "./channels.js"
import { $Controller } from "./controller.js"
import * as dom from "./dom.js"
import {
  createElement as h,
  createElementNS as svg,
  createFragment as Fragment,
  createRef as Ref,
} from "./dom.js"
import * as helpers from "./helpers.js"
import {
  $ChatRouter,
  AutoResize,
  ProgressSignal,
  ReverseScroll,
  createAutoResize
} from "./services.js"
import { $Store, State } from "./store.js"
import { v35, v36 } from "./livechat-api.js"
import { $CommandsController, createCommandsView } from "./commands.js"
import type { Unsubscriber } from "./types.js"
import { BaseContext, ElementWithContext, list } from "./list.js"
import { createMediaViewer, openMediaPreview } from "./media-viewer.js"
import type {
  ArchivedChatsStatus,
  ChatEntity,
  ChatGap,
  ChatRoute,
  FileUploadModal,
  InactiveChatsStatus,
  MessageStatus,
  Modal,
  RestrictedThread,
  SearchResult,
  SneakPeekAsEvent
} from "./types.js"

const LOADER_ICONS_R = 8.5

export function createAppView() {
  const el = h("div", { className: "app" })
  const mainScreen = createMainScreen()
  const commands = createCommandsView()
  const commandsController = $CommandsController()
  const modalsView = createModalsView()
  const mediaViewer = createMediaViewer()

  el.append(
    mainScreen.el,
    commands.el,
    modalsView.el,
    mediaViewer.el
  )

  commandsController.onshow = commands.show

  return {
    el,
    dispose
  }

  function dispose() {
    mainScreen.dispose()
    commands.dispose()
    commandsController.onshow = null!
    commandsController.dispose()
    mediaViewer.dispose()
    modalsView.dispose()
    el.remove()
  }
}

function createMainScreen() {
  const store = $Store()
  const sidebarElRef = Ref<HTMLDivElement>()
  const mainElRef = Ref<HTMLDivElement>()
  const mainHeaderRef = Ref<MainHeaderView>()
  const chatFoldersRef = Ref<ChatFoldersView>()
  const chatListRef = Ref<ChatListView>()
  const chatsViewRef = Ref<ChatsView>()
  const chatSearchResultsRef = Ref<ChatSearchResultsView>()
  const el = h("div", { className: "main" },
    h("div", { className: "sidebar", ref: sidebarElRef },
      createMainHeaderView({ ref: mainHeaderRef }).el,
      createChatFoldersView({ ref: chatFoldersRef }).el,
      ChatListView({ ref: chatListRef }).el,
      createChatSearchResultsView({ ref: chatSearchResultsRef }).el,
    ),
    h("div", { className: "content", ref: mainElRef },
      createChatsView({ ref: chatsViewRef }).el
    )
  )

  const disconnect = store.connect(function (state) {
    return {
      searchMode: state.searchMode
    }
  }, function (props) {
    if (chatFoldersRef.current) {
      chatFoldersRef.current.el.classList.toggle("d-none", props.searchMode !== null)
    }

    if (chatListRef.current) {
      chatListRef.current.el.classList.toggle("d-none", props.searchMode !== null)
    }

    if (chatSearchResultsRef.current) {
      chatSearchResultsRef.current.el.classList.toggle("d-none", props.searchMode === null)
    }
  })

  return {
    el,
    dispose
  }

  function dispose() {
    disconnect()

    if (mainHeaderRef.current) {
      mainHeaderRef.current.dispose()
      mainHeaderRef.current = null!
    }

    if (chatFoldersRef.current) {
      chatFoldersRef.current.dispose()
      chatFoldersRef.current = null!
    }

    if (chatListRef.current) {
      chatListRef.current.dispose()
      chatListRef.current = null!
    }

    if (chatSearchResultsRef.current) {
      chatSearchResultsRef.current.dispose()
      chatSearchResultsRef.current = null!
    }

    if (chatsViewRef.current) {
      chatsViewRef.current.dispose()
      chatsViewRef.current = null!
    }

    sidebarElRef.current = null!
    mainElRef.current = null!
    el.remove()
  }
}

interface MainHeaderView {
  el: HTMLDivElement
  dispose(): void
}

function createMainHeaderView(options: {
  ref: dom.Ref<MainHeaderView>
}): MainHeaderView {
  const store = $Store()
  const controller = $Controller()
  const dropdownMenuElRef = Ref<HTMLDivElement>()
  const routingInputElRef = Ref<HTMLInputElement>()
  const searchInputElRef = controller.chatSearchInputRef
  const searchButtonElRef = Ref<HTMLButtonElement>()
  const myAvatarRef = Ref<AvatarView>()
  const headerMenuElRef = Ref<HTMLDivElement>()
  const menuButtonElRef = Ref<HTMLButtonElement>()
  const backButtonElRef = Ref<HTMLButtonElement>()
  const lightColorModeBtnRef = Ref<HTMLButtonElement>()
  const darkColorModeBtnRef = Ref<HTMLButtonElement>()
  const autoColorModeBtnRef = Ref<HTMLButtonElement>()
  const myProfileNameRef = Ref<HTMLDivElement>()
  const myProfileEmailRef = Ref<HTMLDivElement>()
  const el = h("div", {
    className: "main-header"
  },
    h("div", { className: "header-menu", ref: headerMenuElRef },
      h("button", {
        ref: menuButtonElRef,
        className: "header-menu-button",
        onmousedown: onToggleMenu,
      },
        AvatarView({
          ref: myAvatarRef,
          id: "",
          size: 32,
          alt: "",
          src: "",
        }).el,
      ),

      h("button", {
        ref: backButtonElRef,
        className: "header-menu-button",
        onmousedown: onCloseSearch,
      }, ArrowBackIcon({ size: 24 })),

      h("div", { className: "dropdown-menu", ref: dropdownMenuElRef },
        h("div", { className: "px-3 py-2" },
          h("div", { className: "text-primary text-bold", ref: myProfileNameRef }),
          h("div", { className: "text-secondary", ref: myProfileEmailRef }),
        ),

        h("div", {
          className: "dropdown-item d-flex",
          onclick: onToggleRoutingStatus
        },
          h("div", { className: "flex-1 mr-3" }, "Accepting Chats"),
          h("span", { className: "switch switch-small" },
            h("input", {
              className: "switch-checkbox",
              type: "checkbox",
              id: "switch1",
              ref: routingInputElRef
            }),
            h("label", { className: "switch-label", htmlFor: "switch1" })
          )
        ),

        h("div", {
          className: "dropdown-item",
          onclick: onShowQuickActions
        }, "Quick actions"),

        h("div", { className: "px-3 py-2" },
          h("div", { className: "segment" },
            h("button", {
              className: "segment-button",
              ref: lightColorModeBtnRef,
              onclick: () => store.dispatch({ colorMode: "light" })
            }, helpers.getColorModeName("light")),
            h("span", { className: "segment-separator" }),
            h("button", {
              className: "segment-button",
              ref: darkColorModeBtnRef,
              onclick: () => store.dispatch({ colorMode: "dark" })
            }, helpers.getColorModeName("dark")),
            h("span", { className: "segment-separator" }),
            h("button", {
              className: "segment-button",
              ref: autoColorModeBtnRef,
              onclick: () => store.dispatch({ colorMode: "auto" })
            }, helpers.getColorModeName("auto"))
          )
        ),

        h("div", {
          className: "dropdown-item",
          onclick: onLogout
        }, "Logout")
      )
    ),
    h("div", { className: "header-input" },
      h("input", {
        className: "form-control pr-5",
        placeholder: "Search",
        ref: searchInputElRef,
        onfocus: onSearchFocus,
        onkeyup: onSearchKeyUp,
      }),
      h("button", {
        type: "button",
        className: "header-input-button d-none",
        ref: searchButtonElRef,
        onclick: onClearSearch
      }, CloseIcon({ size: 20 }))
    )
  )

  const disconnect = store.connect(function (state) {
    let myRoutingStatus: v35.agent.RoutingStatus | undefined = undefined

    if (state.myProfile) {
      myRoutingStatus = state.routingStatuses.get(state.myProfile.id)
    }

    return {
      myProfile: state.myProfile,
      searchMode: state.searchMode,
      myRoutingStatus: myRoutingStatus,
      colorModel: state.colorMode,
    }
  }, function (props) {
    if (routingInputElRef.current) {
      routingInputElRef.current.disabled = props.myRoutingStatus != null
      routingInputElRef.current.checked = props.myRoutingStatus === "accepting_chats"
    }

    if (props.myProfile) {
      if (myAvatarRef.current) {
        myAvatarRef.current.update({
          id: props.myProfile.id,
          alt: props.myProfile.name,
          src: props.myProfile.avatar,
          size: 32,
          badge: props.myRoutingStatus
        })
      }

      if (myProfileNameRef.current) {
        myProfileNameRef.current.innerText = props.myProfile.name
      }

      if (myProfileEmailRef.current) {
        myProfileEmailRef.current.innerText = props.myProfile.email
      }
    }

    menuButtonElRef.current.classList.toggle("d-none", props.searchMode !== null)
    backButtonElRef.current.classList.toggle("d-none", props.searchMode === null)
    lightColorModeBtnRef.current.classList.toggle("active", props.colorModel === "light")
    darkColorModeBtnRef.current.classList.toggle("active", props.colorModel === "dark")
    autoColorModeBtnRef.current.classList.toggle("active", props.colorModel === "auto")
  })

  document.addEventListener("click", onGlobalClick)

  return options.ref.current = {
    el,
    dispose
  }

  function dispose() {
    disconnect()
    document.removeEventListener("click", onGlobalClick)
    dropdownMenuElRef.current = null!
    routingInputElRef.current = null!
    searchInputElRef.current = null!
    searchButtonElRef.current = null!
    headerMenuElRef.current = null!
    menuButtonElRef.current.onmousedown = null
    menuButtonElRef.current = null!
    backButtonElRef.current.onmousedown = null
    backButtonElRef.current = null!
    lightColorModeBtnRef.current.onclick = null
    lightColorModeBtnRef.current = null!
    darkColorModeBtnRef.current.onclick = null
    darkColorModeBtnRef.current = null!
    autoColorModeBtnRef.current.onclick = null
    autoColorModeBtnRef.current = null!
    myProfileNameRef.current = null!
    myProfileEmailRef.current = null!
    el.remove()
  }

  function onToggleMenu() {
    if (dropdownMenuElRef.current) {
      dropdownMenuElRef.current.classList.toggle("open")
    }
  }

  function onToggleRoutingStatus(event: MouseEvent) {
    event.preventDefault()
    controller.toggleRoutingStatus()
  }

  function onShowQuickActions(event: MouseEvent) {
    event.preventDefault()
    onToggleMenu()
    $CommandsController().show()
  }

  function onLogout(event: MouseEvent) {
    event.preventDefault()
    onToggleMenu()
    $Controller().logout()
  }

  function onSearchFocus(event: FocusEvent) {
    store.dispatch(function (state) {
      if (state.searchMode === null || searchInputElRef.current?.value.length === 0) {
        return {
          searchMode: "focus"
        }
      }
    })
  }

  function onSearchKeyUp(event: KeyboardEvent) {
    if (!searchInputElRef.current) {
      return
    }

    if (searchButtonElRef.current) {
      searchButtonElRef.current.classList.toggle("d-none", searchButtonElRef.current.value.length === 0)
    }

    if (event.key === "Enter") {
      event.preventDefault()
      controller.search(searchInputElRef.current.value)
    }
  }

  function onClearSearch() {
    controller.cancelSearch()

    if (searchInputElRef.current) {
      searchInputElRef.current.value = ""
    }
  }

  function onCloseSearch() {
    controller.cancelSearch()

    if (searchInputElRef.current) {
      searchInputElRef.current.value = ""
    }

    store.dispatch({
      searchMode: null,
    })
  }

  function onGlobalClick(event: MouseEvent) {
    if (!dropdownMenuElRef.current || !dropdownMenuElRef.current.classList.contains("open")) {
      return
    }

    if (!headerMenuElRef.current) {
      return
    }

    if (!(event.target instanceof Node)) {
      return
    }

    if (!headerMenuElRef.current.contains(event.target)) {
      dropdownMenuElRef.current.classList.remove("open")
    }
  }
}

interface ChatFoldersView {
  el: HTMLDivElement
  dispose(): void
}

interface ChatFoldersViewOptions {
  ref: dom.Ref<ChatFoldersView>
}

function createChatFoldersView(options: ChatFoldersViewOptions): ChatFoldersView {
  const store = $Store()
  const controller = $Controller()
  const myTabBadge = h("span", { className: "tab-badge" })
  const supervisedTabBadge = h("span", { className: "tab-badge" })
  const queuedTabBadge = h("span", { className: "tab-badge" })
  const pinnedTabBadge = h("span", { className: "tab-badge" })
  const allTab = h("button", {
    className: "tab",
    onmouseover() {
      controller.maybeSyncInactiveChats()
    },
    onclick() {
      controller.selectedChatFolder("all")
    }
  }, "All")
  const myTab = h("button", {
    className: "tab",
    onclick() {
      controller.selectedChatFolder("my")
    }
  }, "My", myTabBadge)
  const supervisedTab = h("button", {
    className: "tab",
    onclick() {
      controller.selectedChatFolder("supervised")
    },
  }, "Supervised", supervisedTabBadge)
  const queuedTab = h("button", {
    className: "tab",
    onclick() {
      controller.selectedChatFolder("queued")
    }
  }, "Queued", queuedTabBadge)
  const unassignedTab = h("button", {
    className: "tab",
    onmouseover() {
      controller.maybeSyncPinnedChats()
    },
    onclick() {
      controller.selectedChatFolder("unassigned")
    }
  }, "Unassigned", pinnedTabBadge)
  const archivedTab = h("button", {
    className: "tab",
    onclick() {
      controller.selectedChatFolder("archived")
    },
    onmouseover() {
      controller.maybeSyncArchivedChats()
    }
  }, "Archived")
  const agentsTab = h("button", {
    className: "tab",
    onclick: function () {
      controller.selectedChatFolder("agents")
    }
  }, "Agents")
  const el = h("div", { className: "tabs flex-shrink-0 border-bottom" },
    allTab,
    myTab,
    supervisedTab,
    queuedTab,
    unassignedTab,
    archivedTab,
    agentsTab,
  )
  const storeListener = store.connect(function (state) {
    return {
      selectedChatFolder: state.selectedChatFolder,
      selectedChatId: state.selectedChatId,
      queuedChatIds: state.queuedChatIds,
      supervisedChatIds: state.supervisedChatIds,
      unassignedChatIds: state.unassignedChatIds,
      countMyUnseenChats: countUnseenChats(state.myChatIds),
      countUnseenSupervisedChats: countUnseenChats(state.supervisedChatIds),
      countQueuedUnseenChats: countUnseenChats(state.queuedChatIds),
      countPinnedUnseenChats: countUnseenChats(state.pinnedChatIds),
    }

    function countUnseenChats(chatIds: string[]) {
      return chatIds.reduce(function (count, chatId) {
        const chat = state.chats.get(chatId)

        if (chat && state.myProfile && helpers.hasUnreadMessages(chat, state.myProfile.id)) {
          return count + 1
        }

        return count
      }, 0)
    }
  }, function (props) {
    allTab.classList.toggle("active", props.selectedChatFolder === "all")
    myTab.classList.toggle("active", props.selectedChatFolder === "my")
    supervisedTab.classList.toggle("active", props.selectedChatFolder === "supervised")
    supervisedTab.classList.toggle("hidden", props.supervisedChatIds.length === 0 && props.selectedChatFolder !== "supervised")
    queuedTab.classList.toggle("active", props.selectedChatFolder === "queued")
    queuedTab.classList.toggle("hidden", props.queuedChatIds.length === 0 && props.selectedChatFolder !== "queued")
    unassignedTab.classList.toggle("active", props.selectedChatFolder === "unassigned")
    // unassignedTab.classList.toggle("hidden", props.unassignedChatIds.size === 0 && props.selectedChatFolder !== "unassigned")
    archivedTab.classList.toggle("active", props.selectedChatFolder === "archived")
    agentsTab.classList.toggle("active", props.selectedChatFolder === "agents")
    myTabBadge.textContent = String(props.countMyUnseenChats)
    myTabBadge.classList.toggle("d-none", props.countMyUnseenChats === 0)
    supervisedTabBadge.textContent = String(props.countUnseenSupervisedChats)
    supervisedTabBadge.classList.toggle("d-none", props.countUnseenSupervisedChats === 0)
    queuedTabBadge.textContent = String(props.countQueuedUnseenChats)
    queuedTabBadge.classList.toggle("d-none", props.countQueuedUnseenChats === 0)
    pinnedTabBadge.textContent = String(props.countPinnedUnseenChats)
    pinnedTabBadge.classList.toggle("d-none", props.countPinnedUnseenChats === 0)

  })

  return options.ref.current = {
    el,
    dispose
  }

  function dispose() {
    storeListener()
    allTab.onmouseover = null
    allTab.onclick = null
    myTab.onclick = null
    supervisedTab.onclick = null
    queuedTab.onclick = null
    unassignedTab.onclick = null
    agentsTab.onclick = null
    archivedTab.onclick = null
  }
}

interface ChatListView {
  el: HTMLDivElement
  dispose(): void
}

interface ChatListViewOptions {
  ref: dom.Ref<ChatListView>
}

function ChatListView(options: ChatListViewOptions): ChatListView {
  const controller = $Controller()
  const el = h("div", { className: "chats-lists" })
  const emptyStateEl = h("div", { className: "chats-list-empty hidden" }, "Nothing interesting here yet...")
  const loaderEl = h("div", { className: "sticky-center hidden" },
    h("div", { className: "loader" })
  )
  const agentsList = AgentsChatsList()
  const allChatsList = h("div", { className: "chats-list" })
  const myChatsList = h("div", { className: "chats-list" })
  const supervisedChatsList = h("div", { className: "chats-list" })
  const queuedChatsList = h("div", { className: "chats-list" })
  const unassignedChatsList = h("div", { className: "chats-list" })
  const archivedChatsList = h("div", { className: "chats-list" })
  // let loaderAllChats: HTMLDivElement
  // let loaderArchivedChats: HTMLDivElement

  el.append(
    agentsList.el,
    emptyStateEl,
    loaderEl,
    allChatsList,
    myChatsList,
    supervisedChatsList,
    queuedChatsList,
    unassignedChatsList,
    archivedChatsList,
  )

  allChatsList.addEventListener("scroll", onAllChatsScroll, {
    passive: true
  })

  archivedChatsList.addEventListener("scroll", onArchivedChatsScroll, {
    passive: true
  })

  unassignedChatsList.addEventListener("scroll", onUnassignedChatsScroll, {
    passive: true
  })

  const storeListener = $Store().connect(function (state) {
    return {
      chats: state.chats,
      selectedChatFolder: state.selectedChatFolder,
      myChatIds: state.myChatIds,
      otherChatIds: state.otherChatIds,
      supervisedChatIds: state.supervisedChatIds,
      queuedChatIds: state.queuedChatIds,
      unassignedChatIds: state.unassignedChatIds,
      archivedChatIds: state.archivedChatIds,
      archivedChatsStatus: state.archivedChatsStatus,
      pinnedChatIds: state.pinnedChatIds,
      inactiveChatIds: state.inactiveChatIds,
      inactiveChatsStatus: state.inactiveChatsStatus,
    }
  }, function name(props) {
    // toggle agents list
    agentsList.el.classList.toggle("hidden", props.selectedChatFolder !== "agents")

    // when agents tab open, hide chat's loader and empty state
    loaderEl.classList.toggle("hidden", props.selectedChatFolder === "agents")
    emptyStateEl.classList.toggle("hidden", props.selectedChatFolder === "agents")

    // toggle chats' list
    allChatsList.classList.toggle("hidden", props.selectedChatFolder !== "all")
    myChatsList.classList.toggle("hidden", props.selectedChatFolder !== "my")
    supervisedChatsList.classList.toggle("hidden", props.selectedChatFolder !== "supervised")
    queuedChatsList.classList.toggle("hidden", props.selectedChatFolder !== "queued")
    unassignedChatsList.classList.toggle("hidden", props.selectedChatFolder !== "unassigned")
    archivedChatsList.classList.toggle("hidden", props.selectedChatFolder !== "archived")

    if (props.selectedChatFolder === "all") {
      const chatIds = helpers.unique(
        props.myChatIds,
        props.otherChatIds,
        props.supervisedChatIds,
        props.queuedChatIds,
        props.unassignedChatIds,
        props.inactiveChatIds,
      )

      updateAllChats(chatIds, props.chats, props.inactiveChatsStatus)
    }

    if (props.selectedChatFolder === "my") {
      updateMyChats(Array.from(props.myChatIds))
    }

    if (props.selectedChatFolder === "supervised") {
      updateSupervisedChats(Array.from(props.supervisedChatIds))
    }

    if (props.selectedChatFolder === "queued") {
      updateQueuedChats(Array.from(props.queuedChatIds))
    }

    if (props.selectedChatFolder === "unassigned") {
      updateUnassignedChats(helpers.unique(props.unassignedChatIds, props.pinnedChatIds), props.chats)
    }

    if (props.selectedChatFolder === "archived") {
      updateArchivedChats(props.archivedChatIds, props.archivedChatsStatus)
    }
  })

  return options.ref.current = {
    el,
    dispose
  }

  function dispose() {
    storeListener()
    agentsList.dispose()
    allChatsList.removeEventListener("scroll", onAllChatsScroll)
    archivedChatsList.removeEventListener("scroll", onArchivedChatsScroll)
    unassignedChatsList.removeEventListener("scroll", onUnassignedChatsScroll)
    updateAllChats([], new Map(), "unknown")
    updateMyChats([])
    updateSupervisedChats([])
    updateQueuedChats([])
    updateUnassignedChats([], new Map())
    updateArchivedChats([], "unknown")
    el.remove()
  }

  function updateAllChats(chatIds: string[], chats: Map<string, v35.agent.Chat>, status: InactiveChatsStatus) {
    if (status === "fetching") {
      loaderEl.classList.remove("hidden")
      emptyStateEl.classList.add("hidden")

      return renderChatsList(archivedChatsList, [])
    }

    loaderEl.classList.add("hidden")
    emptyStateEl.classList.toggle("hidden", chatIds.length > 0)

    sortChatIdsByLastMessage(chatIds, chats)

    renderChatsList(allChatsList, chatIds)
  }

  function updateMyChats(chatIds: string[]) {
    loaderEl.classList.add("hidden")
    emptyStateEl.classList.toggle("hidden", chatIds.length > 0)

    renderChatsList(myChatsList, chatIds)
  }

  function updateSupervisedChats(chatIds: string[]) {
    loaderEl.classList.add("hidden")
    emptyStateEl.classList.toggle("hidden", chatIds.length > 0)

    renderChatsList(supervisedChatsList, chatIds)
  }

  function updateQueuedChats(chatIds: string[]) {
    loaderEl.classList.add("hidden")
    emptyStateEl.classList.toggle("hidden", chatIds.length > 0)

    renderChatsList(queuedChatsList, chatIds)
  }

  function updateUnassignedChats(chatIds: string[], chats: Map<string, v35.agent.Chat>) {
    loaderEl.classList.add("hidden")
    emptyStateEl.classList.toggle("hidden", chatIds.length > 0)

    sortChatIdsByLastMessage(chatIds, chats)

    renderChatsList(unassignedChatsList, chatIds)
  }

  function updateArchivedChats(chatIds: string[], status: ArchivedChatsStatus) {
    if (status === "fetching") {
      loaderEl.classList.remove("hidden")
      emptyStateEl.classList.add("hidden")

      return renderChatsList(archivedChatsList, [])
    }

    loaderEl.classList.add("hidden")
    emptyStateEl.classList.toggle("hidden", chatIds.length > 0)

    renderChatsList(archivedChatsList, chatIds)
  }

  function sortChatIdsByLastMessage(chatIds: string[], chats: Map<string, v35.agent.Chat>) {
    let aChat: v35.agent.Chat | undefined
    let bChat: v35.agent.Chat | undefined
    let aLastMessage: v35.agent.Event | void
    let bLastMessage: v35.agent.Event | void
    let aCreatedAt: number
    let bCreatedAt: number

    return chatIds.sort(function (a, b) {
      aChat = chats.get(a)
      bChat = chats.get(b)
      aLastMessage = aChat ? helpers.getChatLastMessage(aChat) : undefined
      bLastMessage = bChat ? helpers.getChatLastMessage(bChat) : undefined
      aCreatedAt = aLastMessage ? aLastMessage.created_at.getTime() : 0
      bCreatedAt = bLastMessage ? bLastMessage.created_at.getTime() : 0

      return bCreatedAt - aCreatedAt
    })
  }

  function renderChatsList(target: HTMLElement, chatIds: string[]) {
    list<string, {
      view: ChatsListItemView
    }>({
      target,
      values: chatIds,
      key: chatId => chatId,
      enter(ctx) {
        ctx.view = new ChatsListItemView({ chatId: ctx.value })
        ctx.el = ctx.view.el
      },
      update() { },
      exit(ctx) {
        ctx.view.dispose()
        ctx.el.remove()
      }
    })
  }

  function onAllChatsScroll(event: Event) {
    if (helpers.isScrollReachedBottom(event)) {
      controller.maybeLoadMoreInactiveChats()
    }
  }

  function onArchivedChatsScroll(event: Event) {
    if (helpers.isScrollReachedBottom(event)) {
      controller.maybeLoadMoreArchivedChats()
    }
  }

  function onUnassignedChatsScroll(event: Event) {
    if (helpers.isScrollReachedBottom(event)) {
      controller.maybeLoadMorePinnedChats()
    }
  }
}

interface ChatSearchResultsView {
  el: HTMLDivElement
  dispose(): void
}

interface ChatSearchResultsViewOptions {
  ref: dom.Ref<ChatSearchResultsView>
}

function createChatSearchResultsView(options: ChatSearchResultsViewOptions) {
  const store = $Store()
  const controller = $Controller()
  const placeholderRef = Ref<HTMLDivElement>()
  const recentRef = Ref<HTMLDivElement>()
  const resultsRef = Ref<HTMLDivElement>()
  const el = h("div", { className: "position-relative flex-basis-100 overflow-auto" },
    h("div", { className: "text-secondary text-center sticky-center", ref: placeholderRef }),
    h("div", { className: "list", ref: recentRef }),
    h("div", { className: "list", ref: resultsRef }),
  )

  const disconnect = store.connect(function (state) {
    return {
      searchMode: state.searchMode,
      searchQuery: state.searchQuery,
      searchResults: state.searchResults,
      searchErrorMessage: state.searchErrorMessage,
      searchRecentQueries: state.searchRecentQueries,
      searchSelectedResult: state.searchSelectedResult,
    }
  }, function (props) {
    if (props.searchMode === null) {
      return
    }

    placeholderRef.current.classList.toggle("d-none", !(
      (props.searchMode === "focus" && props.searchRecentQueries.length === 0) ||
      (props.searchMode === "searching") ||
      (props.searchMode === "results" && props.searchResults.length === 0) ||
      (props.searchMode === "error")
    ))

    if (props.searchMode === "focus" && props.searchRecentQueries.length === 0) {
      placeholderRef.current.innerText = "Search in the chats"
    }

    if (props.searchMode === "searching") {
      placeholderRef.current.innerText = "Searching..."
    }

    if (props.searchMode === "results" && props.searchResults.length === 0) {
      placeholderRef.current.innerText = `No results for "${props.searchQuery}"`
    }

    if (props.searchMode === "error") {
      placeholderRef.current.innerText = props.searchErrorMessage
    }

    recentRef.current.classList.toggle("hidden",
      props.searchMode !== "focus" || props.searchRecentQueries.length === 0
    )

    updateRecentQueries(recentRef.current, props.searchRecentQueries)

    resultsRef.current.classList.toggle("d-none", !(
      props.searchMode === "results" && props.searchResults.length > 0
    ))

    updateResults(resultsRef.current, props.searchResults, props.searchSelectedResult)
  })

  return options.ref.current = {
    el,
    dispose
  }

  function dispose() {
    disconnect()
    el.remove()
  }

  function updateRecentQueries(target: HTMLElement, queries: string[]) {
    list<string, {
      btnRef: dom.Ref<HTMLButtonElement>
      labelRef: dom.Ref<HTMLSpanElement>
    }>({
      target,
      values: queries,
      key: query => query,
      enter(ctx) {
        ctx.btnRef = Ref()
        ctx.labelRef = Ref()
        ctx.el = h("div", {
          className: "list-action d-flex align-items-center justify-content-space-between",
          onclick() {
            controller.updateAndFocusChatSearchInput(ctx.value)
            controller.search(ctx.value)
          }
        },
          h("span", { ref: ctx.labelRef }, ctx.value),
          h("button", {
            type: "button",
            className: "btn-close",
            ref: ctx.btnRef,
            onclick(event) {
              event.preventDefault()
              event.stopPropagation()
              controller.deleteRecentSearchQuery(ctx.value)
            }
          })
        )
      },
      update(ctx) {
        ctx.labelRef.current.innerText = ctx.value
      },
      exit(ctx) {
        ctx.btnRef.current.onclick = null!
        ctx.btnRef.current = null!
        ctx.labelRef.current = null!
        ctx.el.remove()
      }
    })
  }

  function updateResults(target: HTMLElement, results: SearchResult[], searchSelectedResult: string | null) {
    list<SearchResult, {
      listElRef: dom.Ref<HTMLDivElement>
      avatarViewRef: dom.Ref<AvatarView>
    }>({
      target,
      values: results,
      key: result => result?.id,
      enter(ctx) {
        ctx.listElRef = Ref<HTMLDivElement>()
        ctx.avatarViewRef = Ref<AvatarView>()
        ctx.el = h("div", {
          ref: ctx.listElRef,
          className: `list-action d-flex align-items-center ${searchSelectedResult === ctx.value.id ? "active" : ""}`,
          onclick() {
            controller.selectSearchResult(ctx.value)
          }
        },
          h("div", {},
            AvatarView({
              ref: ctx.avatarViewRef,
              id: ctx.value.userId,
              size: 48,
              alt: ctx.value.userName,
              src: ctx.value.userAvatar || void 0
            }).el
          ),
          h("div", { className: "pl-2 mw-0" },
            h("div", { className: "text-bold text-ellipsis" }, ctx.value.userName),
            h("div", { className: "text-clamp-2" }, ctx.value.body),
          )
        )
      },
      update(ctx) {
        ctx.listElRef.current.classList.toggle("active", searchSelectedResult === ctx.value.id)
        ctx.avatarViewRef.current.update({
          id: ctx.value.userId,
          size: 48,
          alt: ctx.value.userName,
          src: ctx.value.userAvatar || void 0
        })
      },
      exit(ctx) {
        ctx.listElRef.current.onclick = null!
        ctx.listElRef.current = null!
        ctx.avatarViewRef.current.dispose()
        ctx.avatarViewRef.current = null!
        ctx.el.remove()
      }
    })
  }
}

/**
 * This view handle only child content. the wrapper should be passed from outside
 */

interface ChatsListItemProps {
  chatId: string
}

interface ChatsListItemConnectedProps {
  chat?: v35.agent.Chat
  myProfileId?: string
  selectedChatId: string | null
}

class ChatsListItemView {
  el: HTMLDivElement

  private chatRoute: ChatRoute | void
  private itemAvatarEl: HTMLDivElement
  private itemAvatar: AvatarView | null
  private chatTitle: Element
  private channelIcon: HTMLSpanElement
  private channel?: Channel
  private chatMeta: Element
  private lastMessageEl: Element
  private badgeEl: Element
  private storeListener: () => void
  private clickListener: Unsubscriber
  private chatRouteListener: Unsubscriber
  private connectedProps?: ChatsListItemConnectedProps
  private _lastMessage: void | v35.agent.Event

  constructor(
    private props: ChatsListItemProps,
    store = $Store(),
    private controller = $Controller(),
    private chatRouter = $ChatRouter(),
  ) {
    this.itemAvatar = null
    this.el = h("div", { className: "chats-list-item", },
      this.itemAvatarEl = h("div", { className: "chat-list-item-avatar" }),
      h("div", { className: "chat-item-caption", },
        h("div", { className: "chat-item-title", },
          h("div", { className: "chat-item-heading" },
            this.chatTitle = h("div", { className: "chat-item-name text-ellipsis", textContent: "Unnamed visitor" }),
            this.channelIcon = h("span", { className: "chat-item-channel d-none" })
          ),
          this.chatMeta = h("div", { className: "chat-item-meta" })
        ),
        h("div", { className: "chat-item-subtitle" },
          this.lastMessageEl = h("div", { className: "chat-item-last-message" }),
          this.badgeEl = h("div", { className: "chat-item-badge" })
        )
      ),
    )

    this._lastMessage = void 0;

    this.clickListener = dom.addListener(this.el, "click", () => this.selectChat())
    this.chatRoute = this.controller.getCurrentChatRoute(props.chatId)

    this.storeListener = store.lazyConnect<ChatsListItemConnectedProps>(
      state => this.storeMapper(state),
      props => this.render(props)
    )

    this.chatRouteListener = this.chatRouter.onChatRouteChange(transition => {
      if (transition.chatId === props.chatId) {
        this.chatRoute = transition.finalChatRoute

        if (this.connectedProps) {
          this.render(this.connectedProps)
        }
      }
    })
  }

  dispose() {
    this.storeListener()
    this.clickListener()
    this.chatRouteListener()
    this.itemAvatar?.dispose()
    this.el.remove()
  }

  selectChat() {
    this.controller.selectChat(this.props.chatId)
  }

  protected render(props: ChatsListItemConnectedProps) {
    const channel = getChannel(props.chat?.properties.source?.customer_client_id)

    if (channel !== this.channel) {
      this.channel = channel
      const icon = ChannelIcon(channel)

      this.channelIcon.replaceChildren(...(icon ? [icon] : []))
      this.channelIcon.classList.toggle("d-none", !icon)
    }

    if (props.chat) {
      const user = helpers.getChatRecipient(props.chat.users)
      const lastMessage = helpers.getChatLastMessage(props.chat)
      let unseenMessagesCount = 0

      if (props.myProfileId) {
        unseenMessagesCount = helpers.countUnseenMessages(props.chat, props.myProfileId)
      }

      if (user && !this.itemAvatar) {
        this.itemAvatarEl.append(
          (
            this.itemAvatar = AvatarView({
              id: user.id,
              size: 48,
              alt: user.name,
              src: user.avatar
            })
          ).el
        )
      }
      else if (user && this.itemAvatar) {
        this.itemAvatar.update({
          id: user.id,
          size: 48,
          alt: user.name,
          src: user.avatar,
        })

      }

      if (user) {
        this.chatTitle.textContent = user.name
      }
      else {
        this.chatTitle.textContent = "Unnamed visitor"
      }

      if (this.chatRoute === "queued") {
        this.lastMessageEl.textContent = `Waiting in a queue`
      }
      else if (this.chatRoute === "unassigned") {
        this.lastMessageEl.textContent = `Unassigned chat waiting for reply`
      }
      else if (lastMessage && this._lastMessage !== lastMessage) {
        this.lastMessageEl.textContent = helpers.stringifyChatEntity(lastMessage)
        this.chatMeta.textContent = helpers.formatTime(lastMessage.created_at)
        this._lastMessage = lastMessage
      }

      this.badgeEl.classList.toggle("d-none", unseenMessagesCount === 0)
      this.badgeEl.textContent = String(unseenMessagesCount)
    }

    // update selected item
    if (this.props.chatId === props.selectedChatId) {
      this.el.classList.add("selected")
    }
    else {
      this.el.classList.remove("selected")
    }
  }

  protected storeMapper(state: State): ChatsListItemConnectedProps {
    return {
      chat: state.chats.get(this.props.chatId),
      myProfileId: state.myProfile?.id,
      selectedChatId: state.selectedChatId,
    }
  }
}

interface ChatsView {
  el: HTMLElement
  dispose(): void
}

interface ChatsViewOptions {
  ref?: dom.Ref<ChatsView>
}

function createChatsView(options?: ChatsViewOptions): ChatsView {
  const store = $Store()
  const lruChatViews = new helpers.LRUCache<ChatView>(10)
  const lruAgentChatViews = new helpers.LRUCache<AgentChatView>(10)
  const el = h("div", { className: "chats" })

  const lruChatViewsUnsubscribe = lruChatViews.addListener("removed", function (chatView) {
    chatView.dispose()
  })

  const lruAgentChatViewsUnsubscribe = lruAgentChatViews.addListener("removed", function (chatView) {
    chatView.dispose()
  })

  const storeListener = store.connect(function (state) {
    return {
      selectedAgentId: state.selectedAgentId,
      selectedChatId: state.selectedChatId
    }
  }, render)

  const self: ChatsView = {
    el,
    dispose
  }

  if (options?.ref) {
    options.ref.current = self
  }

  return self

  function dispose() {
    lruChatViews.dispose()
    lruChatViewsUnsubscribe()

    lruAgentChatViews.dispose()
    lruAgentChatViewsUnsubscribe()

    storeListener()
    el.remove()
  }

  function render(props: {
    selectedAgentId: string | null
    selectedChatId: string | null
  }) {
    el.classList.toggle("chats--empty", !props.selectedChatId && !props.selectedAgentId)

    lruChatViews.forEach(function (v) {
      v.hide()
    })

    lruAgentChatViews.forEach(function (v) {
      v.hide()
    })

    if (props.selectedChatId) {
      getChatViewInstance(props.selectedChatId).show()
    }

    if (props.selectedAgentId) {
      getAgentChatViewInstance(props.selectedAgentId).show()
    }
  }

  function getChatViewInstance(chatId: string): ChatView {
    let chatView = lruChatViews.get(chatId)

    if (chatView) {
      return chatView
    }

    chatView = createChatView({ chatId })

    el.append(chatView.el)

    lruChatViews.set(chatId, chatView)

    return chatView
  }

  function getAgentChatViewInstance(agentId: string): AgentChatView {
    let chatView = lruAgentChatViews.get(agentId)

    if (chatView) {
      return chatView
    }

    chatView = AgentChatView(agentId)

    el.append(chatView.el)

    lruAgentChatViews.set(agentId, chatView)

    return chatView
  }
}


interface ChatView {
  el: HTMLElement
  dispose(): void
  show(): void
  hide(): void
  highlightEvent(eventId: string): void
}

interface ChatViewOptions {
  chatId: string
  ref?: dom.Ref<ChatView>
}

function createChatView(options: ChatViewOptions) {
  const controller = $Controller()
  const abort = new AbortController()
  const chatId = options.chatId
  const chatRef = Ref<ChatFeedView>()
  const detailsRef = Ref<CustomerDetailsView>()

  const el = h("div", { className: "chat" },
    createChatFeedView({ chatId, ref: chatRef }).el,
    createCustomerDetailsView({ chatId, ref: detailsRef }).el
  )

  const self: ChatView = {
    el,
    dispose,
    show,
    hide,
    highlightEvent,
  }

  if (options?.ref) {
    options.ref.current = self
  }

  return self

  function dispose() {
    if (controller.visibleChatViewRef.current === self) {
      controller.visibleChatViewRef.current = null!
    }
    abort.abort()
    chatRef.current.dispose()
    chatRef.current = null!
    detailsRef.current.dispose()
    detailsRef.current = null!
    el.remove()
  }

  function show() {
    el.classList.remove("hidden")
    controller.visibleChatViewRef.current = self
  }

  function hide() {
    if (controller.visibleChatViewRef.current === self) {
      controller.visibleChatViewRef.current = null!
    }

    el.classList.add("hidden")
  }

  function highlightEvent(eventId: string) {
    chatRef.current.highlightEvent(eventId)
  }
}

interface ChatFeedView {
  el: HTMLDivElement
  dispose(): void
  highlightEvent(eventId: string): void
}

interface ChatFeedViewProps {
  chatId: string
  ref: dom.Ref<ChatFeedView>
}

function createChatFeedView(props: ChatFeedViewProps) {
  const chatBodyRef = Ref<ChatBodyView>()
  const chatHeaderRef = Ref<ChatHeaderView>()
  const chatFooterRef = Ref<ChatFooter>()

  const el = h("div", {
    className: "chat-feed"
  },
    createChatHeaderView({
      chatId: props.chatId,
      ref: chatHeaderRef
    }).el,
    (createChatBodyView({
      chatId: props.chatId,
      ref: chatBodyRef
    })).el,
    createChatFooter({
      chatId: props.chatId,
      ref: chatFooterRef,
    }).el,
  )

  return props.ref.current = {
    el,
    dispose,
    highlightEvent
  }

  function dispose() {
    chatHeaderRef.current.dispose()
    chatHeaderRef.current = null!
    chatBodyRef.current.dispose()
    chatBodyRef.current = null!
    chatFooterRef.current.dispose()
    chatFooterRef.current = null!
    el.remove()
  }

  function highlightEvent(eventId: string) {
    chatBodyRef.current.highlightEvent(eventId)
  }
}

interface ChatHeaderView {
  el: HTMLDivElement
  dispose(): void
}

function createChatHeaderView(props: {
  chatId: string
  ref: dom.Ref<ChatHeaderView>,
}, controller = $Controller(), commands = $CommandsController()) {
  let el: HTMLDivElement
  let headerAvatarEl: HTMLDivElement
  let headerAvatar: AvatarView | null = null
  const headerTitleRef = Ref<HTMLDivElement>()

  el = h("div", { className: "chat-header" },
    headerAvatarEl = h("div", { className: "chat-header-avatar" }),
    h("div", { className: "chat-header-details" },
      h("div", { className: "chat-header-title text-ellipsis", ref: headerTitleRef })
    ),
    h("div", { className: "chat-header-menu" },
      h("div", { className: "chat-header-more-button" },
        h("button", {
          className: "chat-header-more-label",
          onclick() {
            controller.toggleDetailsSection()
          }
        }, "Details"),

        h("button", {
          className: "chat-header-more-label",
          onclick() {
            commands.show()
          }
        }, "More")
      ),
    )
  )

  const disconnectStore = $Store().lazyConnect(
    function (state: State) {
      const chat = state.chats.get(props.chatId)
      const user = chat ? helpers.getChatRecipient(chat.users) : void 0

      return { user }
    },
    function (props) {
      if (props.user && !headerAvatar) {
        headerAvatarEl.append(
          (
            headerAvatar = AvatarView({
              id: props.user.id,
              size: 36,
              alt: props.user.name,
              src: props.user.avatar
            })
          ).el
        )
      }

      if (props.user) {
        headerTitleRef.current.textContent = props.user.name
      }
    }
  )

  return props.ref.current = {
    el,
    dispose
  }

  function dispose() {
    disconnectStore()
    headerTitleRef.current = null!
    headerAvatar?.dispose()
    el.remove()
  }
}

interface ChatFooter {
  el: HTMLDivElement
  dispose(): void
}

function createChatFooter(props: {
  readonly chatId: string
  ref: dom.Ref<ChatFooter>
}) {
  const el = h("div", { className: "chat-footer" })
  const chatRouter = $ChatRouter()
  let composer: ComposerView | null = null
  let chatQuickActions: ChatQuickActions | null = null

  const unsubscribe = chatRouter.onChatRouteChange(function (event) {
    if (event.chatId === props.chatId) {
      updateContent(event.finalChatRoute)
    }
  });

  const chatRoute = $Controller().getCurrentChatRoute(props.chatId)

  if (chatRoute) {
    updateContent(chatRoute)
  }

  return props.ref.current = {
    el,
    dispose
  }

  function dispose() {
    unsubscribe()
    composer?.dispose()
    chatQuickActions?.dispose()
    el.remove()
  }

  function updateContent(chatRoute: ChatRoute) {
    const visibleComposer = chatRoute === "my" || chatRoute === "supervised"

    toggleComposer(visibleComposer)
    toggleChatQuickActions(!visibleComposer)
  }

  function toggleComposer(force: boolean) {
    if (force && !composer) {
      composer = createComposerView({
        chatId: props.chatId
      })
      el.append(composer.el)
    }

    if (!force && composer) {
      composer.dispose()
      composer = null
    }
  }

  function toggleChatQuickActions(force: boolean) {
    if (force && !chatQuickActions) {
      chatQuickActions = createChatQuickActions({ chatId: props.chatId })
      el.append(chatQuickActions.el)
    }

    if (!force && chatQuickActions) {
      chatQuickActions.dispose()
      chatQuickActions = null
    }
  }
}

interface ChatBodyView {
  el: HTMLDivElement
  dispose(): void
  highlightEvent(eventId: string): void
}

interface ChatBodyViewProps {
  chatId: string
  ref: dom.Ref<ChatBodyView>
}

function createChatBodyView(props: ChatBodyViewProps): ChatBodyView {
  const store = $Store()
  const controller = $Controller()
  const messagesElRef = Ref<HTMLDivElement>()
  const onThrottledScrollMessages = helpers.throttle(onScrollMessages, 200)
  const el = h("div", { className: "chat-body" },
    h("div", { className: "messages", ref: messagesElRef })
  )

  el.addEventListener("scroll", onThrottledScrollMessages, {
    passive: true
  })

  const reverseScroll = new ReverseScroll(el, messagesElRef.current)
  const storeListener = store.connect(state => {
    return {
      chat: state.chats.get(props.chatId),
      myProfileId: state.myProfile?.id,
      sneakPeak: state.sneakPeeks.get(props.chatId),
      messageStatuses: state.messageStatuses,
      filesUpload: state.filesUpload,
    }
  }, function (props) {
    if (!props.chat || !props.myProfileId) {
      return
    }

    const messages = helpers.getChatEntities(props.chat, props.sneakPeak)

    renderMessages(messages, props.messageStatuses, props.chat, props.myProfileId, props.filesUpload)

    onThrottledScrollMessages()
  })

  const self: ChatBodyView = {
    el,
    dispose,
    highlightEvent,
  }

  if (props.ref) {
    props.ref.current = self
  }

  return self

  function dispose() {
    onThrottledScrollMessages.cancel()
    el.removeEventListener("scroll", onThrottledScrollMessages)
    storeListener()
    reverseScroll.dispose()
    el.remove()
  }

  function renderMessages(
    chatEntities: ChatEntity[],
    messageStatuses: Map<string, MessageStatus>,
    chat: v35.agent.Chat,
    myProfileId: string,
    filesUpload: Map<string, [ProgressSignal, AbortController]>
  ) {
    const users = helpers.mapBy(chat.users, "id")
    const customer = helpers.getChatRecipient(chat.users)
    const dateLabels = helpers.getDataLabels(chatEntities)

    list<ChatEntity, {
      message: Message<ChatEntity>
      dateEl: HTMLDivElement
    }>({
      target: messagesElRef.current,
      values: chatEntities,
      key: m => m?.id,
      enter(ctx) {
        const fileUpload = ctx.value.type === "file" && ctx.value.custom_id ? filesUpload.get(ctx.value.custom_id) : null

        ctx.message = Message({
          message: ctx.value,
          nextMessage: chatEntities[ctx.index + 1],
          prevMessage: chatEntities[ctx.index - 1],
          myProfileId: myProfileId,
          author: getAuthor(ctx.value),
          messageStatus: getMessageStatus(ctx.value),
          isMessageSeen: isMessageSeen(ctx.value),
          abortController: fileUpload ? fileUpload[1] : null,
          progressSignal: fileUpload ? fileUpload[0] : null,
        })

        ctx.dateEl = h("div", { className: "message-date" })
        ctx.dateEl.textContent = dateLabels[ctx.index]
        ctx.dateEl.hidden = !dateLabels[ctx.index]

        ctx.el = h("div", { className: "message-entry" },
          ctx.dateEl,
          ctx.message.el
        )
      },
      update(ctx) {
        ctx.dateEl.textContent = dateLabels[ctx.index]
        ctx.dateEl.hidden = !dateLabels[ctx.index]

        const fileUpload = ctx.value.type === "file" && ctx.value.custom_id ? filesUpload.get(ctx.value.custom_id) : null

        ctx.message.update({
          message: ctx.value,
          nextMessage: chatEntities[ctx.index + 1],
          prevMessage: chatEntities[ctx.index - 1],
          myProfileId,
          author: getAuthor(ctx.value),
          messageStatus: getMessageStatus(ctx.value),
          isMessageSeen: isMessageSeen(ctx.value),
          abortController: fileUpload ? fileUpload[1] : null,
          progressSignal: fileUpload ? fileUpload[0] : null,
        })
      },
      exit(ctx) {
        ctx.dateEl.remove()
        ctx.dateEl = null!
        ctx.message.dispose()
        ctx.message = null!
        ctx.el.remove()
      }
    })

    function getAuthor(message: ChatEntity) {
      if (message.type !== "system_message" && message.type !== "restricted_thread" && message.type !== "chat_gap") {
        return users.get(message.author_id)
      }
    }

    function isMessageSeen(message: ChatEntity) {
      if (message.type === "system_message" || message.type === "chat_gap" || message.type === "sneak_peek" || message.type === "restricted_thread") {
        return false
      }

      if (message.author_id !== myProfileId) {
        return false
      }

      if (customer && customer.events_seen_up_to.getTime() >= message.created_at.getTime()) {
        return true
      }

      return false
    }

    function getMessageStatus(message: ChatEntity) {
      if ((message.type === "message" || message.type === "file") && message.custom_id) {
        return messageStatuses.get(message.custom_id)
      }
    }
  }

  function onScrollMessages() {
    const clientHeight = el.clientHeight
    const children = messagesElRef.current.children as HTMLCollectionOf<ElementWithContext<BaseContext<ChatEntity>>>
    let child: ElementWithContext<BaseContext<ChatEntity>>
    let d: ChatEntity | undefined
    let i: number

    for (i = children.length - 1; i >= 0; i--) {
      child = children[i]
      d = child.$context.value

      if (!d) {
        continue
      }

      if (d.type === "chat_gap") {
        const rect = child.getBoundingClientRect()

        if (rect.top >= 0 && rect.bottom <= clientHeight) {
          controller.maybeSyncChatGap(props.chatId, d, {
            onLoad() {
              reverseScroll.stickToCurrent()
            }
          })
        }

        continue
      }

      if (d.type === "file" ||
        d.type === "form" ||
        d.type === "filled_form" ||
        d.type === "message" ||
        d.type === "rich_message"
      ) {
        const rect = child.getBoundingClientRect()

        if (rect.top >= 0 && rect.bottom <= clientHeight) {
          controller.maybeMarkEventsAsSeen(props.chatId, d)
        }

        continue
      }
    }
  }

  function highlightEvent(eventId: string) {
    for (let i = 0; i < messagesElRef.current.children.length; i++) {
      const messageEl = messagesElRef.current.children[i] as ElementWithContext<
        BaseContext<ChatEntity> & { view: Message }
      >

      const messageData = messageEl.$context.value
      const messageView = messageEl.$context.view

      if (!messageData || !messageView) {
        continue
      }

      if (messageData.type === "message" && messageData.id === eventId) {
        return messageView.highlight()
      }
    }
  }
}

/**
 * Composer View
 */

type ComposerView = ReturnType<typeof createComposerView>

type ComposerProps = {
  chatId: string
}

let composerCounter = 0

export function createComposerView(
  props: ComposerProps,
  store = $Store(),
  controller = $Controller(),
  chatRouter = $ChatRouter()
) {
  const composerId = `composer_${++composerCounter}`
  const modeSelectRef = Ref<HTMLSelectElement>()
  const inputRef = Ref<HTMLTextAreaElement>()
  const sendButtonRef = Ref<HTMLButtonElement>()
  const fileInputRef = Ref<HTMLInputElement>()
  const composerActionsRef = Ref<ComposerActions>()
  const cannedResponseNoticeRef = Ref<CannedResponseNotice>()
  const listeners = helpers.createUnsubscribers()
  let chatGroupIds: number[] = [0]
  let chatRoute = controller.getCurrentChatRoute(props.chatId)
  let autoResize: AutoResize | null = null
  let autocompleteKey = ""
  let autocompleteQuery = ""
  let cannedResponses: Map<number, v36.conf.CannedResponse[]> = new Map()

  const el = h("div", {
    className: helpers.cx("composer", {
      "composer--supervised": store.getComposerMode(props.chatId, chatRoute) === "note"
    })
  },
    createCannedResponseNotice({
      ref: cannedResponseNoticeRef,
      onGrant() {
        saveDraft()
        controller.authorize()
      },
      onDismiss() {
        store.dispatch({
          cannedResponsesNoticeDismissed: true
        })
        inputRef.current.focus()
      },
    }).el,
    new ComposerActions({
      items: [],
      ref: composerActionsRef,
    }).el,

    h("div", { className: "d-flex flex-direction-row" },
      h("label", { className: "composer-file" },
        AttachIcon({ size: 21 }),
        h("input", {
          type: "file",
          multiple: true,
          className: "composer-file-input",
          onchange: handleChangeFileInput,
          ref: fileInputRef
        })
      ),

      h("textarea", {
        id: composerId,
        rows: 1,
        className: "composer-input",
        placeholder: placeholderText(),
        value: store.getState().composerDrafts.get(props.chatId) || "",
        ref: inputRef,
        oninput: onInput,
        onkeydown: onInputKeyDown,
        onkeyup: onInutKeyUp,
      }),

      h("button", {
        className: "composer-send",
        ref: sendButtonRef,
        disabled: true,
        onclick: handleSend,
      }, SendIcon({ size: 24 })),
      h("div", { className: "composer-mode" },
        CaretDownFillIcon({ size: "1em" }),
        h("select", {
          id: `${composerId}_mode`,
          className: "composer-mode-select",
          ariaLabel: "Message type",
          ref: modeSelectRef,
          onchange: handleModeChange,
        },
          h("option", { value: "message" }, "Message"),
          h("option", { value: "note" }, "Note")
        )
      )
    )
  )

  autoResize = createAutoResize(inputRef.current)

  listeners.add(chatRouter.onChatRouteChange(function (t) {
    if (t.chatId === props.chatId) {
      chatRoute = t.finalChatRoute
      render()
    }
  }))

  listeners.add(composerActionsRef.current.addListener("selected", function (item) {
    if (autocompleteKey.length > 0) {
      replaceAutocompleteQuery(item.text)
      render()
    }
  }))

  const disconnectStore = store.lazyConnect(
    function (state) {
      const chat = state.chats.get(props.chatId)

      return {
        cannedResponses: state.cannedResponses,
        composerMode: state.composerModes.get(props.chatId),
        chatGroupIds: chat?.access.group_ids
      }
    },
    function (nextProps) {
      cannedResponses = nextProps.cannedResponses
      chatGroupIds = nextProps.chatGroupIds || [0]
      render()
    }
  )

  return {
    el,
    dispose
  }

  function dispose() {
    disconnectStore()

    modeSelectRef.current.onchange = null
    modeSelectRef.current = null!

    cannedResponseNoticeRef.current.dispose()
    cannedResponseNoticeRef.current = null!

    if (autoResize) {
      autoResize.dispose()
    }

    listeners.removeAll()

    inputRef.current.onkeydown = null
    inputRef.current.onkeyup = null
    inputRef.current.oninput = null
    inputRef.current = null!

    if (sendButtonRef.current) {
      sendButtonRef.current.onclick = null
      sendButtonRef.current = null!
    }

    if (fileInputRef.current) {
      fileInputRef.current.onchange = null!
      fileInputRef.current.onpaste = null!
      fileInputRef.current = null!
    }

    if (composerActionsRef.current) {
      composerActionsRef.current.dispose()
      composerActionsRef.current = null!
    }

    el.remove()
  }

  function replaceAutocompleteQuery(text: string) {
    const input = inputRef.current

    if (!input) {
      return
    }

    const start = (input.selectionStart ?? 0) - autocompleteKey.length - autocompleteQuery.length + text.length

    input.value = input.value.replace(autocompleteKey + autocompleteQuery, text);
    input.setSelectionRange(start, start)
    autocompleteKey = ""
    autocompleteQuery = ""
    saveDraft()
    autoResize?.resize()
  }

  function saveDraft() {
    const text = inputRef.current.value

    store.dispatch(function (state) {
      const composerDrafts = new Map(state.composerDrafts)
      const composerModes = new Map(state.composerModes)

      if (text) {
        composerDrafts.set(props.chatId, text)
        composerModes.set(props.chatId, store.getComposerMode(props.chatId, chatRoute))
      }
      else {
        composerDrafts.delete(props.chatId)
      }

      return { composerDrafts, composerModes }
    })
  }

  function updateAutocomplete() {
    const input = inputRef.current
    const autocomplete = helpers.extractAutocompleteQuery(input.value, input.selectionStart || 0)

    autocompleteKey = autocomplete.key
    autocompleteQuery = autocomplete.query
  }

  function onInput() {
    saveDraft()
    updateAutocomplete()
    render()
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (autocompleteKey.length > 0) {
      composerActionsRef.current.handleKeyDown(event)
    }

    if (event.defaultPrevented) {
      return // Do nothing if event already handled
    }

    if (event.key === "Enter" && event.shiftKey === false) {
      event.preventDefault()
      handleSend()
      return
    }
  }

  function onInputKeyDown(event: KeyboardEvent) {
    handleKeyDown(event)
    render()
  }

  function onInutKeyUp(event: KeyboardEvent) {
    handleKeyUp(event)
    render()
  }

  function handleKeyUp(event: KeyboardEvent) {
    if (!inputRef.current) {
      return
    }

    updateAutocomplete()

    if (event.defaultPrevented) {
      return // Do nothing if event already handled
    }
  }

  function handleSend() {
    if (!inputRef.current) {
      return
    }

    const text = inputRef.current.value.trim()

    if (text.length === 0) {
      return // nothing to send
    }

    controller.sendTextMessage(props.chatId, text)

    inputRef.current.value = ""

    saveDraft()
    updateAutocomplete()
    render()

    if (autoResize) {
      autoResize.resize()
    }
  }

  function handleModeChange() {
    const mode = modeSelectRef.current.value

    if (mode !== "message" && mode !== "note") {
      return
    }

    store.dispatch(state => ({
      composerModes: new Map(state.composerModes).set(props.chatId, mode)
    }))

    render()
  }

  function handleChangeFileInput(event: Event) {
    if (!fileInputRef.current) {
      return
    }

    const files = fileInputRef.current.files

    if (!files) {
      return
    }

    store.dispatch({
      openModal: {
        type: "file-upload-modal",
        chatId: props.chatId,
        files: Array.from(files)
      }
    })

    fileInputRef.current.value = "";
  }

  function render() {
    const mode = store.getComposerMode(props.chatId, chatRoute)
    const state = store.getState()

    sendButtonRef.current.disabled = inputRef.current.value.trim().length === 0

    el.classList.toggle("composer--supervised", mode === "note")

    modeSelectRef.current.value = mode
    modeSelectRef.current.title = mode === "note" ? "Note" : "Message"

    inputRef.current.placeholder = placeholderText()

    if (state.cannedResponsesAuthorizationRequired || !autocompleteKey) {
      composerActionsRef.current.setProps({ items: [] })
      composerActionsRef.current.toggle(false)
    }
    else {
      const groupIds = helpers.unique([0], chatGroupIds)

      let items = groupIds
        .map(groupId => cannedResponses.get(groupId))
        .reduce<ComposerActionsListItem[]>((prev, curr) => {
          if (Array.isArray(curr)) {
            for (let i = 0; i < curr.length; i++) {
              const cannedResponse = curr[i];
              const tagsStr = cannedResponse.tags.map(v => `#${v}`).join(", ")

              prev.push({
                id: String(cannedResponse.id),
                title: tagsStr,
                text: cannedResponse.text,
              })
            }
          }

          return prev
        }, [])

      if (autocompleteQuery.length > 0) {
        items = items.filter(item => item.title.includes(autocompleteQuery));
      }

      composerActionsRef.current.setProps({ items })

      composerActionsRef.current.toggle(autocompleteKey.length > 0 && items.length > 0)
    }
  }

  function placeholderText() {
    if (store.getComposerMode(props.chatId, chatRoute) === "note") {
      return "Write a private note… The customer can’t see this."
    }

    return "Write a message…"
  }
}

type ChatQuickActions = ReturnType<typeof createChatQuickActions>

function createChatQuickActions(props: {
  readonly chatId: string
}) {
  const el = h("div", { className: "chat-quick-actions" })
  const assignToMeBtn = h("button", { className: "chat-quick-action" }, "Assign to me")
  const superviseBtn = h("button", { className: "chat-quick-action" }, "Supervise")
  const takeOverBtn = h("button", { className: "chat-quick-action" }, "Take over")
  const unpinChatBtn = h("button", { className: "chat-quick-action" }, "Archive")

  const ctrl = $Controller()

  const unsubscribe = $ChatRouter().onChatRouteChange(function (event) {
    if (event.chatId === props.chatId) {
      update(event.finalChatRoute)
    }
  })

  const currChatRoute = $Controller().getCurrentChatRoute(props.chatId)

  if (currChatRoute) {
    update(currChatRoute)
  }

  el.append(
    assignToMeBtn,
    superviseBtn,
    takeOverBtn,
    unpinChatBtn,
  )

  assignToMeBtn.onclick = assignToMe
  superviseBtn.onclick = supervise
  takeOverBtn.onclick = takeOver
  unpinChatBtn.onclick = function () {
    ctrl.unpinChat(props.chatId)
  }

  return {
    el,
    dispose
  }

  function dispose() {
    unsubscribe()
    assignToMeBtn.onclick = null!
    superviseBtn.onclick = null!
    takeOverBtn.onclick = null!
    unpinChatBtn.onclick = null!
    el.remove()
  }

  function update(chatRoute: ChatRoute) {
    assignToMeBtn.classList.toggle("hidden", !(
      chatRoute === "unassigned" || chatRoute === "pinned" || chatRoute === "queued" || chatRoute === "closed"
    ))
    superviseBtn.classList.toggle("hidden", chatRoute !== "other")
    takeOverBtn.classList.toggle("hidden", chatRoute !== "other")
    unpinChatBtn.classList.toggle("hidden", chatRoute !== "pinned")
  }

  function assignToMe() {
    ctrl.assignChatToMe(props.chatId)
  }

  function supervise() {
    ctrl.startSuperviseChat(props.chatId)
  }

  function takeOver() {
    ctrl.takeOverChat(props.chatId)
  }
}

type CannedResponseNotice = {
  el: HTMLDivElement
  dispose(): void
}

type CannedResponseNoticeProps = {
  ref?: dom.Ref<CannedResponseNotice>
  onGrant(): void
  onDismiss(): void
}

function createCannedResponseNotice(
  props: CannedResponseNoticeProps,
  store = $Store(),
): CannedResponseNotice {
  const grantButtonRef = Ref<HTMLButtonElement>()
  const dismisButtonRef = Ref<HTMLButtonElement>()
  const {
    cannedResponsesAuthorizationRequired,
    cannedResponsesNoticeDismissed
  } = store.getState()
  const el = h("div", {
    className: "canned-responses-notice",
    hidden: !(
      cannedResponsesAuthorizationRequired && !cannedResponsesNoticeDismissed
    )
  },
    h("div", { role: "status" },
      h("strong", {}, "Enable canned responses"),
      h("p", {}, "Grant access to use public and personal canned responses.")
    ),
    h("div", { className: "canned-responses-notice-actions" },
      h("button", {
        ref: grantButtonRef,
        type: "button",
        className: "btn btn-sm",
        textContent: "Grant access",
        onclick: props.onGrant,
      }),
      h("button", {
        ref: dismisButtonRef,
        type: "button",
        className: "btn btn-sm btn-secondary",
        textContent: "Not now",
        onclick: props.onDismiss
      })
    )
  )

  const disconnectStore = store.lazyConnect(
    function (state) {
      return {
        cannedResponsesAuthorizationRequired: state.cannedResponsesAuthorizationRequired,
        cannedResponsesNoticeDismissed: state.cannedResponsesNoticeDismissed,
      }
    },
    function ({
      cannedResponsesAuthorizationRequired,
      cannedResponsesNoticeDismissed
    }) {
      el.hidden = !(
        cannedResponsesAuthorizationRequired && !cannedResponsesNoticeDismissed
      )
    }
  )

  const view: CannedResponseNotice = {
    el,
    dispose
  }

  if (props?.ref) {
    props.ref.current = view
  }

  return view

  function dispose() {
    disconnectStore()

    grantButtonRef.current.onclick = null
    grantButtonRef.current = null!

    dismisButtonRef.current.onclick = null
    dismisButtonRef.current = null!

    el.remove()
  }
}

interface ComposerActionsListItem {
  id: string
  title: string
  text: string
}

interface ComposerActionsProps {
  items: ComposerActionsListItem[]
  ref?: dom.Ref<ComposerActions>
}

interface ComposerActionsEvents {
  selected(item: ComposerActionsListItem): void
}

class ComposerActions extends helpers.TypedEventEmitter<ComposerActionsEvents> {
  el: HTMLDivElement
  listEl: HTMLDivElement
  selectedItem: number

  constructor(protected props: ComposerActionsProps) {
    super()

    if (props.ref) {
      props.ref.current = this
    }

    this.el = h("div", { className: "composer-actions" },
      this.listEl = h("div", { className: "composer-actions-list" })
    )
    this.selectedItem = 0
    this.render()
  }

  dispose() {
    this.el.remove()
  }

  setProps(props: ComposerActionsProps) {
    if (this.props.items.length !== props.items.length) {
      this.selectedItem = 0
    }

    this.props = props

    this.render()
  }

  handleKeyDown(event: KeyboardEvent) {
    if (this.props.items.length === 0) {
      return
    }

    if (event.key === "ArrowDown") {
      this.updateSelectedItem(1)
      this.render()
      event.preventDefault()
    }

    if (event.key === "ArrowUp") {
      this.updateSelectedItem(-1)
      this.render()
      event.preventDefault()
    }

    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault()
      this.emit("selected", this.props.items[this.selectedItem])
    }
  }

  toggle(isShown: boolean) {
    dom.toggleEl(this.el, isShown)
  }

  protected updateSelectedItem(offset: number) {
    this.selectedItem += offset

    if (this.selectedItem < 0) {
      this.selectedItem = this.props.items.length - 1
    }

    if (this.selectedItem > this.props.items.length - 1) {
      this.selectedItem = 0
    }
  }

  protected render() {
    const that = this

    list<ComposerActionsListItem, { el: HTMLDivElement }>({
      target: this.listEl,
      values: this.props.items,
      key: d => d?.id,
      enter(ctx) {
        const classNames = helpers.cx("composer-action", {
          active: that.selectedItem === ctx.index
        })
        const item = h("div", { className: classNames },
          h("div", { className: "composer-action-title", textContent: ctx.value.title }),
          h("div", { className: "composer-action-text", textContent: ctx.value.text })
        )

        item.onclick = function () {
          that.emit("selected", ctx.value)
        }

        ctx.el = item
      },
      update(ctx) {
        const selected = that.selectedItem === ctx.index

        ctx.el.classList.toggle("active", selected)

        if (selected) {
          ctx.el.scrollIntoView({ block: "nearest" })
        }
      },
      exit(ctx) {
        ctx.el.oninput = null!
        ctx.el.remove()
      }
    })
  }
}

export interface Message<T = ChatEntity> {
  el: HTMLElement
  dispose(): void
  highlight(): void
  update(props: MessageViewProps<T>): void
}

export interface MessageViewProps<T = ChatEntity> {
  message: T
  prevMessage: ChatEntity | null
  nextMessage: ChatEntity | null
  myProfileId: string
  author?: v35.agent.User
  messageStatus?: MessageStatus
  isMessageSeen: boolean
  abortController: AbortController | null
  progressSignal: ProgressSignal | null
}

function Message(props: MessageViewProps<ChatEntity>): Message<ChatEntity> {
  const message = props.message
  const nextMessage = props.nextMessage
  const prevMessage = props.prevMessage
  const author = props.author
  const myProfileId = props.myProfileId
  const isMessageSeen = props.isMessageSeen
  const abortSignal = props.abortController
  const progressSignal = props.progressSignal

  if (message.type === "message") {
    return TextMessage({ message, nextMessage, prevMessage, author, myProfileId, isMessageSeen, abortController: abortSignal, progressSignal })
  }

  if (message.type === "file") {
    return FileMessage({ message, nextMessage, prevMessage, author, myProfileId, isMessageSeen, abortController: abortSignal, progressSignal })
  }

  if (message.type === "filled_form") {
    return FilledFormMessage({ message, nextMessage, prevMessage, author, myProfileId, isMessageSeen, abortController: abortSignal, progressSignal })
  }

  if (message.type === "rich_message") {
    return RichMessageMessage({ message, nextMessage, prevMessage, author, myProfileId, isMessageSeen, abortController: abortSignal, progressSignal })
  }

  if (message.type === "system_message") {
    return SystemMessage({ message, nextMessage, prevMessage, author, myProfileId, isMessageSeen, abortController: abortSignal, progressSignal })
  }

  if (message.type === "restricted_thread") {
    return RestrictedThreadMessage({ message, nextMessage, prevMessage, author, myProfileId, isMessageSeen, abortController: abortSignal, progressSignal })
  }

  if (message.type === "chat_gap") {
    return ChatGapMessage({ message, nextMessage, prevMessage, author, myProfileId, isMessageSeen, abortController: abortSignal, progressSignal })
  }

  if (message.type === "sneak_peek") {
    return SneakPeekMessage({ message, nextMessage, prevMessage, author, myProfileId, isMessageSeen, abortController: abortSignal, progressSignal })
  }

  return UnsupportedMessage({ message, nextMessage, prevMessage, author, myProfileId, isMessageSeen, abortController: abortSignal, progressSignal })
}

function TextMessage(props: MessageViewProps<v35.agent.MessageEvent>): Message<v35.agent.MessageEvent> {
  const avatarRef = Ref<AvatarView>()
  const indicatorRef = Ref<MessageIndicator>()
  const myMessage = props.author?.id === props.myProfileId
  const html = helpers.linkify(props.message.text)
  const el = h("div", {
    className: helpers.cx("message", myMessage ? "right" : "left"),
  },
    props.author && !myMessage && h("div", {
      className: "message-avatar",
    },
      AvatarView({
        id: props.author.id,
        alt: props.author.name,
        src: props.author.avatar,
        preview: true,
        size: 36,
        ref: avatarRef
      }).el
    ),
    h("div", { className: `message-bubble ${props.message.visibility === "agents" ? "message-bubble-note" : ""}` },
      !myMessage && props.author && h("div", {
        className: "text-small text-secondary text-ellipsis"
      }, props.author.name),

      h("div", { className: "message-text clearfix" },
        h("span", { innerHTML: html }),
        MessageIndicator({
          time: helpers.formatHoursMinutes(props.message.created_at),
          status: props.messageStatus,
          isMessageSeen: props.isMessageSeen,
          ref: indicatorRef
        }).el
      )
    )
  )

  return {
    el,
    dispose,
    update,
    highlight
  }

  function dispose() {
    indicatorRef.current?.dispose()
    indicatorRef.current = null!
    avatarRef.current?.dispose()
    avatarRef.current = null!

    el.remove()
  }

  function update(props: MessageViewProps<v35.agent.MessageEvent>) {
    if (indicatorRef.current) {
      indicatorRef.current.update({
        time: helpers.formatHoursMinutes(props.message.created_at),
        status: props.messageStatus,
        isMessageSeen: props.isMessageSeen,
        ref: indicatorRef
      })
    }
  }

  function highlight() {

  }
}

function FileMessage(props: MessageViewProps<v35.agent.FileEvent>): Message<v35.agent.FileEvent> {
  const messageIndicatorRef = Ref<MessageIndicator>()
  const avatarViewRef = Ref<AvatarView>()
  const progressButtonRef = Ref<ProgressButton>()
  const subtitleRef = Ref<HTMLDivElement>()
  const imageProgressContainer = Ref<HTMLDivElement>()
  const progressLabelRef = Ref<HTMLDivElement>()
  const fileEarmarkRef = Ref<SVGSVGElement>()
  const myMessage = props.author?.id === props.myProfileId
  const el = h("div", {
    className: helpers.cx("message", myMessage ? "right" : "left"),
  })

  let progressSignal = props.progressSignal

  if (props.author && !myMessage) {
    el.append(
      h("div", { className: "message-avatar" },
        AvatarView({
          id: props.author.id,
          alt: props.author.name,
          src: props.author.avatar,
          preview: true,
          size: 36,
          ref: avatarViewRef
        }).el
      )
    )
  }

  if (helpers.getFileContentType(props.message).startsWith("image/")) {
    const width = 280
    let height = 300

    if (
      typeof props.message.width === "number" &&
      typeof props.message.height === "number" &&
      props.message.width > 0 &&
      props.message.height > 0
    ) {
      height = width * props.message.height / props.message.width
    }

    el.append(h("div", {
      className: "message-image-container"
    },
      h("img", {
        className: "message-image",
        tabIndex: 0,
        onclick: previewAttachment,
        onkeydown: function (event: KeyboardEvent) {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault()
            previewAttachment()
          }
        },
        src: props.message.thumbnail2x_url,
        alt: props.message.name,
        width,
        height,
      }),
      MessageIndicator({
        sticky: true,
        contrast: true,
        time: helpers.formatHoursMinutes(props.message.created_at),
        status: props.messageStatus,
        isMessageSeen: props.isMessageSeen,
        ref: messageIndicatorRef
      }).el,
      h("div", { className: "message-image-progress-container", ref: imageProgressContainer },
        createProgressButton({
          ref: progressButtonRef,
          progress: 0,
          size: 48,
          onClick() {
            props.abortController?.abort()
          }
        }).el
      )
    ))
  }
  else if (helpers.getFileContentType(props.message).startsWith("video/")) {
    el.append(h("div", {
      className: "message-image-container"
    },
      h("video", {
        className: "message-video",
        autoplay: true,
        muted: true,
        playsInline: true,
        width: 280,
        height: 280,
      },
        h("source", {
          type: helpers.getFileContentType(props.message),
          src: props.message.url,
        }),
        h("p", {},
          "Your browser does not support the video. ",
          h("a", {
            href: props.message.url,
            download: props.message.name
          }, "Download")
        ),
      ),
      h("button", {
        className: "message-video-overlay",
        type: "button",
        ariaLabel: `Preview video: ${props.message.name}`,
        onclick: previewAttachment,
      }),
      MessageIndicator({
        sticky: true,
        contrast: true,
        time: helpers.formatHoursMinutes(props.message.created_at),
        status: props.messageStatus,
        isMessageSeen: props.isMessageSeen,
        ref: messageIndicatorRef
      }).el,
      h("div", { className: "message-image-progress-container", ref: imageProgressContainer },
        createProgressButton({
          ref: progressButtonRef,
          progress: 0,
          size: 48,
          onClick() {
            props.abortController?.abort()
          }
        }).el
      )
    ))
  }
  else {
    el.append(
      h("div", { className: `message-bubble ${props.message.visibility === "agents" ? "message-bubble-note" : ""}` },
        h("div", { className: "message-file" },
          h("div", { className: "message-file-icon" },
            FileEarmarkIcon({ size: 24, ref: fileEarmarkRef }),
            createProgressButton({
              ref: progressButtonRef,
              progress: 0,
              size: 24,
              onClick() {
                props.abortController?.abort()
              }
            }).el
          ),
          h("div", { className: "message-file-details" },
            h("div", { className: "text-primary text-ellipsis" }, props.message.name),
            h("div", { className: "text-secondary clearfix" },
              h("span", { ref: subtitleRef }, helpers.formatSize(props.message.size, true)),
              h("span", { ref: progressLabelRef }, "Loading..."),
              MessageIndicator({
                time: helpers.formatHoursMinutes(props.message.created_at),
                status: props.messageStatus,
                isMessageSeen: props.isMessageSeen,
                ref: messageIndicatorRef
              }).el)
          )
        )
      )
    )
  }

  if (props.progressSignal) {
    progressSignal = props.progressSignal
    progressSignal.onprogress = updateProgressStatus
  }

  el.querySelector(".message-image")?.setAttribute("role", "button")
  el.querySelector(".message-image")?.setAttribute(
    "aria-label",
    `Preview ${props.message.name}`
  )
  toggleProgress(Boolean(props.progressSignal))

  return { el, dispose, update, highlight }

  function dispose() {
    if (messageIndicatorRef.current) {
      messageIndicatorRef.current.dispose()
      messageIndicatorRef.current = null!
    }

    if (avatarViewRef.current) {
      avatarViewRef.current.dispose()
      avatarViewRef.current = null!
    }

    if (progressButtonRef.current) {
      progressButtonRef.current.dispose()
      progressButtonRef.current = null!
    }

    subtitleRef.current = null!
    progressLabelRef.current = null!
    fileEarmarkRef.current = null!
    imageProgressContainer.current = null!

    if (progressSignal) {
      progressSignal.onprogress = null
    }

    el.remove()
  }

  function previewAttachment() {
    if (props.progressSignal) {
      return
    }

    if (props.message.url.startsWith("blob:")) {
      return
    }

    if (props.messageStatus === "failed") {
      return
    }

    if (props.messageStatus === "sending") {
      return
    }

    const kind = helpers.getFileContentType(props.message).startsWith("video/")
      ? "video"
      : "image"

    openMediaPreview({
      kind,
      src: props.message.url,
      name: props.message.name,
      alt: props.message.alternative_text || props.message.name,
      inlineVideo: el.querySelector("video") || undefined,
    })
  }

  function update(nextProps: MessageViewProps<v35.agent.FileEvent>) {
    if (messageIndicatorRef.current) {
      messageIndicatorRef.current.update({
        time: helpers.formatHoursMinutes(nextProps.message.created_at),
        status: nextProps.messageStatus,
        isMessageSeen: nextProps.isMessageSeen,
        ref: messageIndicatorRef
      })
    }

    if (progressSignal && !nextProps.progressSignal) {
      progressSignal.onprogress = null
      progressSignal = null
      toggleProgress(false)
    }

    if (!progressSignal && nextProps.progressSignal) {
      progressSignal = nextProps.progressSignal
      progressSignal.onprogress = updateProgressStatus
      toggleProgress(true)
    }

    if (
      props.message.url !== nextProps.message.url ||
      props.message.thumbnail2x_url !== nextProps.message.thumbnail2x_url
    ) {
      const img = el.querySelector<HTMLImageElement>(".message-image")

      if (img) {
        img.src = nextProps.message.thumbnail2x_url || nextProps.message.url
      }

      const video = el.querySelector("video")

      if (video) {
        video.src = nextProps.message.url
        video.load()
      }
    }
    props = nextProps
    toggleProgress(Boolean(props.progressSignal))
  }

  function highlight() { }

  function updateProgressStatus(event: ProgressEvent) {
    const total = event.total
    const loaded = event.loaded

    if (typeof total === "number" && typeof loaded === "number") {
      const progress = loaded / total

      if (progressLabelRef.current) {
        progressLabelRef.current.innerText = `${Math.round(progress * 100)}% loaded`
      }

      progressButtonRef.current.update({ progress })
    }
  }

  function toggleProgress(on: boolean) {
    const img = el.querySelector<HTMLImageElement>(".message-image")
    const expand = el.querySelector<HTMLButtonElement>(".message-video-overlay")
    const disabled = on ||
      props.message.url.startsWith("blob:") ||
      props.messageStatus === "failed"

    if (img) {
      img.tabIndex = disabled ? -1 : 0
      img.setAttribute("aria-disabled", String(disabled))
    }

    if (expand) {
      expand.disabled = disabled
    }

    if (imageProgressContainer.current) {
      imageProgressContainer.current.classList.toggle("hidden", !on)
    }

    if (subtitleRef.current) {
      subtitleRef.current.classList.toggle("hidden", on)
    }

    if (progressLabelRef.current) {
      progressLabelRef.current.classList.toggle("hidden", !on)
    }

    progressButtonRef.current.el.classList.toggle("hidden", !on)

    if (fileEarmarkRef.current) {
      fileEarmarkRef.current.classList.toggle("hidden", on)
    }
  }
}

function RichMessageMessage(props: MessageViewProps<v35.agent.RichMessageEvent>): Message<v35.agent.RichMessageEvent> {
  const avatarViewRef = Ref<AvatarView>()
  const messageIndicatorRef = Ref<MessageIndicator>()
  const myMessage = props.author?.id === props.myProfileId
  const el = h("div", {
    className: `message ${myMessage ? "right" : "left"}`
  },
    props.author && !myMessage && (
      h("div", { className: "message-avatar" },
        AvatarView({
          id: props.author.id,
          alt: props.author.name,
          src: props.author.avatar,
          preview: true,
          size: 36,
          ref: avatarViewRef
        }).el
      )
    ),

    props.message.template_id === "quick_replies" && h("div", { className: "message-quick-replies" },
      ...props.message.elements.map(function (element) {
        return Fragment({},
          element.title && h("div", { className: `message-bubble ${props.message.visibility === "agents" ? "message-bubble-note" : ""}` },
            !myMessage && props.author && (
              h("div", { className: "text-small text-secondary" }, props.author.name)
            ),

            h("div", { className: "message-text clearfix" },
              element.title,
              MessageIndicator({
                time: helpers.formatHoursMinutes(props.message.created_at),
                status: props.messageStatus,
                isMessageSeen: props.isMessageSeen,
                ref: messageIndicatorRef
              }).el
            )
          ),

          element.buttons && element.buttons.length > 0 && (
            h("div", { className: "message-buttons" },
              ...element.buttons.map(function (button) {
                return h("button", { className: "btn btn-secondary btn-sm mr-2", disabled: true }, button.text)
              })
            )
          )
        )
      })
    ),

    props.message.template_id === "cards" && h("div", { className: "message-cards" },
      !myMessage && props.author && (
        h("div", { className: "text-small text-secondary" }, props.author.name)
      ),
      h("div", { className: "message-card-elements" },
        ...props.message.elements.map(function (element) {
          return h("div", { className: "message-card" },
            element.image && h("div", { className: "message-card-img-container" },
              h("img", {
                className: "message-card-img",
                role: "button",
                tabIndex: 0,
                onclick: function () {
                  openMediaPreview({
                    kind: "image",
                    src: element.image!.url,
                    name: element.image!.name || "Image",
                    alt: element.image!.alternative_text
                  })
                },
                onkeydown: function (event: KeyboardEvent) {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault()
                    openMediaPreview({
                      kind: "image",
                      src: element.image!.url,
                      name: element.image!.name || "Image",
                      alt: element.image!.alternative_text
                    })
                  }
                },
                src: element.image.url,
                alt: element.image.alternative_text
              })
            ),
            (element.title || element.subtitle) && h("div", { className: "p-2" },
              element.title && h("div", { className: "mb-1 text-primary" }, element.title),
              element.subtitle && h("div", { className: "mb-1 text-secondary" }, element.subtitle)
            ),
            element.buttons && element.buttons.length > 0 && (
              h("div", { className: "message-card-buttons" },
                ...element.buttons.map(function (button) {
                  return h("button", {
                    className: "message-card-button",
                    disabled: true
                  }, button.text)
                })
              )
            )
          )
        })
      )
    )
  )

  return { el, dispose, update, highlight }

  function dispose() {
    if (messageIndicatorRef.current) {
      messageIndicatorRef.current.dispose()
      messageIndicatorRef.current = null!
    }

    if (avatarViewRef.current) {
      avatarViewRef.current.dispose()
      avatarViewRef.current = null!
    }

    el.remove()
  }

  function update(props: MessageViewProps<v35.agent.RichMessageEvent>) {
    if (messageIndicatorRef.current) {
      messageIndicatorRef.current.update({
        time: helpers.formatHoursMinutes(props.message.created_at),
        status: props.messageStatus,
        isMessageSeen: props.isMessageSeen,
        ref: messageIndicatorRef
      })
    }
  }

  function highlight() {

  }
}

function FilledFormMessage(props: MessageViewProps<v35.agent.FilledFormEvent>): Message<v35.agent.FilledFormEvent> {
  const avatarViewRef = Ref<AvatarView>()
  const messageIndicatorRef = Ref<MessageIndicator>()
  const myMessage = props.author?.id === props.myProfileId
  const el = h("div", {
    className: `message ${myMessage ? "right" : "left"}`
  },
    props.author && !myMessage && h("div", {
      className: "message-avatar",
    },
      AvatarView({
        id: props.author.id,
        alt: props.author.name,
        src: props.author.avatar,
        preview: true,
        size: 36,
        ref: avatarViewRef
      }).el
    ),
    h("div", { className: `message-bubble ${props.message.visibility === "agents" ? "message-bubble-note" : ""}` },
      !myMessage && props.author && h("div", {
        className: "text-small text-secondary text-ellipsis"
      }, props.author.name),
      h("div", { className: "message-text clearfix" },
        h("div", { className: "text-primary text-bold mb-2" },
          helpers.stringifyFormType(props.message.form_type || props.message.form_id)
        ),
        ...props.message.fields.map(function (field, index, arr) {
          return h("div", { className: index === arr.length - 1 ? "mb-0" : "mb-2" },
            h("div", { className: "text-small text-secondary" }, field.label),
            h("div", { className: "text-primary" }, helpers.stringifyFilledFormAnswer(field.answer || field.answers))
          )
        }),
        MessageIndicator({
          time: helpers.formatHoursMinutes(props.message.created_at),
          status: props.messageStatus,
          isMessageSeen: props.isMessageSeen,
          ref: messageIndicatorRef
        }).el
      )
    )
  )

  return { el, dispose, update, highlight }

  function dispose() {
    messageIndicatorRef.current.dispose()
    messageIndicatorRef.current = null!
    avatarViewRef.current.dispose()
    avatarViewRef.current = null!
    el.remove()
  }

  function update(props: MessageViewProps<v35.agent.FilledFormEvent>) {

  }

  function highlight() {

  }
}

function SystemMessage(props: MessageViewProps<v35.agent.SystemMessageEvent>): Message<v35.agent.SystemMessageEvent> {
  const el = h("div", { className: "message message-system text-secondary" },
    props.message.text
  )

  return { el, dispose, update, highlight }

  function dispose() {
    el.remove()
  }

  function update(props: MessageViewProps<v35.agent.SystemMessageEvent>) {

  }

  function highlight() {

  }
}

function RestrictedThreadMessage(props: MessageViewProps<RestrictedThread>): Message<RestrictedThread> {
  const el = h("div", { className: "message center" },
    h("div", { className: "text-secondary" }, props.message.text)
  )

  return { el, dispose, update, highlight }

  function dispose() {
    el.remove()
  }

  function update(props: MessageViewProps<RestrictedThread>) { }

  function highlight() { }
}

function ChatGapMessage(props: MessageViewProps<ChatGap>): Message<ChatGap> {
  const el = h("div", { className: "message" },
    "Loading chat messages..."
  )

  return { el, dispose, update, highlight }

  function dispose() {
    el.remove()
  }

  function update(props: MessageViewProps<ChatGap>) {

  }

  function highlight() {

  }
}

function SneakPeekMessage(props: MessageViewProps<SneakPeekAsEvent>): Message<SneakPeekAsEvent> {
  const avatarViewRef = Ref<AvatarView>()
  const myMessage = props.author?.id === props.myProfileId
  const textElRef = Ref<HTMLSpanElement>()
  const el = h("div", { className: `message ${myMessage ? "right" : "left"}` },
    props.author && !myMessage && h("div", {
      className: "message-avatar",
    },
      AvatarView({
        id: props.author.id,
        alt: props.author.name,
        src: props.author.avatar,
        preview: true,
        size: 36,
        ref: avatarViewRef
      }).el
    ),
    h("div", { className: "message-bubble" },
      !myMessage && props.author && h("div", { className: "text-small text-secondary" }, props.author.name),
      h("div", { className: "message-text" },
        h("span", {}, "✍️ "),
        h("span", { ref: textElRef }, props.message.text),
        h("span", {}, "...")
      )
    )
  )

  return { el, dispose, update, highlight }

  function dispose() {
    if (textElRef.current) {
      textElRef.current = null!
    }

    if (avatarViewRef.current) {
      avatarViewRef.current.dispose()
      avatarViewRef.current = null!
    }

    el.remove()
  }

  function update(props: MessageViewProps<SneakPeekAsEvent>) {
    if (textElRef.current) {
      textElRef.current.textContent = props.message.text
    }
  }

  function highlight() {

  }
}

function UnsupportedMessage(props: MessageViewProps<any>): Message<any> {
  const el = h("div", { className: "message" },
    "Unsupported message..."
  )

  return { el, dispose, update, highlight }

  function dispose() {
    el.remove()
  }

  function update(props: MessageViewProps<any>) {

  }

  function highlight() {

  }
}

interface MessageIndicator {
  el: HTMLDivElement
  dispose(): void
  update(props: MessageIndicatorProps): void
}

interface MessageIndicatorProps {
  time: string
  sticky?: true
  contrast?: boolean
  status?: MessageStatus
  isMessageSeen: boolean
  ref: dom.Ref<MessageIndicator>
}

function MessageIndicator(props: MessageIndicatorProps): MessageIndicator {
  const timeElRef = Ref<HTMLDivElement>()
  const el = h("div", { className: `message-indicator ${props.sticky ? "sticky" : ""} ${props.contrast ? "contrast" : ""}` },
    h("span", { ref: timeElRef, className: "message-indicator-time" }, props.time || ""),
    ClockIcon({ size: 14, class: "message-indicator-icon message-indicator-clock-icon" }),
    CheckIcon({ size: 14, class: "message-indicator-icon message-indicator-check-icon" }),
    CheckIcon({ size: 14, class: "message-indicator-icon message-indicator-fail-icon" }), // todo: fix wrong icon for failed status
    CheckAllIcon({ size: 14, class: "message-indicator-icon message-indicator-check-all-icon" })
  )

  el.dataset.status = stringifyMessageStatus(props.status)
  el.dataset.messageSeen = stringifyMessageSeen(props.isMessageSeen)

  update(props)

  return props.ref.current = {
    el,
    dispose,
    update
  }

  function dispose() {
    timeElRef.current = null!
    el.remove()
  }

  function update(props: MessageIndicatorProps) {
    el.dataset.status = stringifyMessageStatus(props.status)
    el.dataset.messageSeen = stringifyMessageSeen(props.isMessageSeen)
    // el.classList.toggle("sticky", props.sticky)
    // el.classList.toggle("contrast", props.contrast)
    timeElRef.current.textContent = props.time
  }

  function stringifyMessageStatus(messageStatus?: MessageStatus) {
    return String(messageStatus || "unknown")
  }

  function stringifyMessageSeen(isMessageSeen?: boolean) {
    return String(typeof isMessageSeen === "boolean" ? isMessageSeen : "unknown")
  }
}

interface CustomerDetailsView {
  el: HTMLDivElement
  dispose(): void
}

interface DetailsViewProps {
  chatId: string
  ref: dom.Ref<CustomerDetailsView>
}

interface DetailsItem {
  name: string
  value: string
}

function createCustomerDetailsView(props: DetailsViewProps): CustomerDetailsView {
  const store = $Store()
  const controller = $Controller()
  const nameElRef = Ref<HTMLDivElement>()
  const emailElRef = Ref<HTMLDivElement>()
  const avatarViewRef = Ref<AvatarView>()
  const detailsElRef = Ref<HTMLDivElement>()
  const el = h("div", { className: "details" },
    h("div", { className: "details-header" },
      h("div", { className: "details-title" }, "Details")
    ),
    h("div", { className: "details-body" },
      h("div", { className: "d-flex p-2 px-3 border-bottom" },
        h("div", { className: "details-avatar" },
          AvatarView({
            ref: avatarViewRef,
            id: props.chatId,
            size: 48,
            alt: "",
            src: "",
          }).el
        ),
        h("div", { className: "mw-0" },
          h("div", { className: "text-primary text-ellipsis", ref: nameElRef }),
          h("div", { className: "text-secondary", ref: emailElRef })
        )
      ),

      h("div", { className: "mb-3", ref: detailsElRef })
    )
  )

  const disconnect = store.lazyConnect(function (state) {
    const chat = state.chats.get(props.chatId)
    const customer = chat ? helpers.getChatRecipient(chat.users) : void 0

    return {
      chat,
      user: customer,
      parsedUserAgents: state.parsedUserAgents,
      showDetailsSection: state.showDetailsSection,
      groups: state.groups,
    }
  }, function (props) {
    const user = props.user
    const lastVisit = user && user.type === "customer" ? user.last_visit : null
    const statistics = user && user.type === "customer" ? user.statistics : null
    const fields = user && user.type === "customer" ? user.session_fields : void 0
    const geolocation = lastVisit ? lastVisit.geolocation : void 0
    const details: DetailsItem[] = []

    if (nameElRef.current) {
      nameElRef.current.textContent = user ? user.name : "Unnamed customer"
    }

    if (emailElRef.current) {
      emailElRef.current.textContent = user ? user.email : "-"
    }

    if (user && avatarViewRef.current) {
      avatarViewRef.current.update({ id: user.id, size: 48, alt: user.name, src: user.avatar })
    }

    if (props.chat) {
      const groups = new Map(props.groups.map(g => [g.id, g]))
      const groupsNames = props.chat.access.group_ids.map(function (groupId) {
        return groups.get(groupId)?.name || `Group ${groupId}`
      })

      details.push({
        name: "Group",
        value: groupsNames.join(", ")
      })
    }

    if (geolocation) {
      details.push({
        name: "Location",
        value: helpers.stringifyGeolocation(geolocation)
      })
    }

    if (lastVisit?.user_agent) {
      const parsedUserAgent = props.parsedUserAgents[lastVisit.user_agent]
      const item: DetailsItem = {
        name: "Device",
        value: "Loading..."
      }

      if (!parsedUserAgent) {
        requestAnimationFrame(function () {
          controller.maybeParseUserAgent(lastVisit.user_agent)
        })
      }

      if (parsedUserAgent?.status === "done") {
        item.value = helpers.formatUserAgent(parsedUserAgent.userAgent)
      }

      if (parsedUserAgent?.status === "failed") {
        item.value = "Unknown device details"
      }

      details.push(item)
    }

    if (lastVisit) {
      details.push({
        name: "IP Address",
        value: lastVisit.ip || "127.0.0.1",
      })

      if (lastVisit.last_pages.length > 0) {
        const lastPage = lastVisit.last_pages[lastVisit.last_pages.length - 1]

        details.push({
          name: "Last page",
          value: lastPage.url
        })
      }
    }

    if (statistics) {
      details.push({
        name: "Statistics",
        value: `${statistics.threads_count} conversations and ${statistics.visits_count} visits`
      })
    }

    if (fields && fields.length > 0) {
      for (const field of fields) {
        const keys = Object.keys(field)

        for (const key of keys) {
          details.push({
            name: key,
            value: String(field[key] || "")
          })
        }
      }
    }

    if (detailsElRef.current) {
      renderDetailsItems(detailsElRef.current, details)
    }

    dom.toggleEl(el, props.showDetailsSection)
  })

  controller.syncGroups()

  return props.ref.current = {
    el,
    dispose
  }

  function dispose() {
    disconnect()

    if (nameElRef.current) {
      nameElRef.current = null!
    }

    if (emailElRef.current) {
      emailElRef.current = null!
    }

    if (avatarViewRef.current) {
      avatarViewRef.current.dispose()
      avatarViewRef.current = null!
    }

    if (detailsElRef.current) {
      renderDetailsItems(detailsElRef.current, [])
      detailsElRef.current = null!
    }

    el.remove()
  }

  function renderDetailsItems(target: HTMLElement, details: DetailsItem[]) {
    list<DetailsItem, {
      nameElRef: dom.Ref<HTMLDivElement>
      valueElRef: dom.Ref<HTMLDivElement>
    }>({
      target,
      values: details,
      key: (v) => v?.name,
      enter(ctx) {
        ctx.nameElRef = Ref<HTMLDivElement>()
        ctx.valueElRef = Ref<HTMLDivElement>()

        ctx.el = h("div", { className: "p-2 px-3 border-bottom" },
          h("small", {
            className: "text-secondary break-word",
            ref: ctx.nameElRef
          }, ctx.value.name),
          h("div", {
            className: "text-primary break-word",
            ref: ctx.valueElRef
          }, ctx.value.value),
        )
      },
      update(ctx) {
        ctx.nameElRef.current.textContent = ctx.value.name
        ctx.valueElRef.current.textContent = ctx.value.value
      },
      exit(ctx) {
        ctx.nameElRef.current = null!
        ctx.valueElRef.current = null!
        ctx.el.remove()
      }
    })
  }
}

export interface AvatarView {
  el: HTMLDivElement
  dispose(): void
  update(props: AvatarViewProps): void
}

export interface AvatarViewProps {
  id: string
  size: number,
  alt: string,
  src?: string
  preview?: boolean
  badge?: "accepting_chats" | "not_accepting_chats" | "offline"
}

export function AvatarView(props: AvatarViewProps & {
  ref?: dom.Ref<AvatarView>
}): AvatarView {
  const imageElRef = Ref<HTMLDivElement>()
  const imgElRef = Ref<HTMLImageElement>()
  const initialsElRef = Ref<HTMLDivElement>()
  const badgeElRef = Ref<HTMLDivElement>()
  const el = h("div", { className: "avatar" },
    h("div", { className: "avatar-image", ref: imageElRef },
      h("img", { src: props.src, alt: props.alt, ref: imgElRef })
    ),
    h("div", {
      className: "avatar-initials",
      textContent: helpers.getInitials(props.alt),
      ref: initialsElRef,
    }),
    h("div", { className: "avatar-badge", ref: badgeElRef })
  )

  el.addEventListener("click", onPreview)
  el.addEventListener("keydown", onPreviewKey)

  function onPreview() {
    const img = imgElRef.current

    if (
      el.getAttribute("role") === "button" &&
      img?.getAttribute("src") &&
      !hasImageError
    ) {
      openMediaPreview({
        kind: "image",
        src: img.src,
        name: img.alt,
        alt: img.alt
      })
    }
  }

  function onPreviewKey(event: KeyboardEvent) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault()
      onPreview()
    }
  }

  let hasValidImage = false
  let hasImageError = false
  imgElRef.current.onload = onImgLoad
  imgElRef.current.onerror = onImgError

  update(props)

  const avatarView: AvatarView = {
    el,
    dispose,
    update
  }

  if (props.ref) {
    props.ref.current = avatarView
  }

  return avatarView

  function dispose() {
    el.removeEventListener("click", onPreview)
    el.removeEventListener("keydown", onPreviewKey)
    imgElRef.current.onload = null
    imgElRef.current.onerror = null
    imageElRef.current = null!
    initialsElRef.current = null!
    badgeElRef.current = null!

    el.remove()
  }

  function update(props: AvatarViewProps) {
    el.style.width = `${props.size}px`
    el.style.height = `${props.size}px`

    if (el.id !== props.id) {
      el.id = props.id
      el.style.backgroundColor = randomColor(props.id)
    }

    imgElRef.current.alt = props.alt

    const nextSrc = props.src || ""
    const previewEnabled = Boolean(props.preview && nextSrc)
    el.tabIndex = previewEnabled ? 0 : -1

    if (previewEnabled) {
      el.setAttribute("role", "button")
      el.setAttribute("aria-label", `Preview ${props.alt}`)
    }
    else {
      el.removeAttribute("role")
      el.removeAttribute("aria-label")
    }
    const currentSrc = imgElRef.current.getAttribute("src") || ""
    if (currentSrc !== nextSrc) {
      hasValidImage = false
      hasImageError = false
      imgElRef.current.src = nextSrc
      if (imageElRef.current) {
        imageElRef.current.classList.toggle("hidden", !nextSrc)
      }
    }

    if (!nextSrc) {
      setInitialsHidden(false)
    } else if (hasValidImage) {
      setInitialsHidden(true)
    } else {
      setInitialsHidden(false)
    }

    syncImageState(nextSrc)

    if (hasImageError && imageElRef.current) {
      imageElRef.current.classList.add("hidden")
    }

    // @todo: append / remove img based on src

    initialsElRef.current.style.lineHeight = `${props.size}px`
    initialsElRef.current.textContent = helpers.getInitials(props.alt)

    badgeElRef.current.classList.toggle("accepting_chats", props.badge === "accepting_chats")
    badgeElRef.current.classList.toggle("not_accepting_chats", props.badge === "not_accepting_chats")
    badgeElRef.current.classList.toggle("offline", props.badge === "offline")
  }

  function onImgError() {
    hasValidImage = false
    hasImageError = true
    if (imageElRef.current) {
      imageElRef.current.classList.add("hidden")
    }
    setInitialsHidden(false)
  }

  function onImgLoad() {
    hasValidImage = true
    hasImageError = false

    if (imageElRef.current) {
      imageElRef.current.classList.remove("hidden")
    }

    setInitialsHidden(true)
  }

  function syncImageState(src: string) {
    if (!src) {
      hasValidImage = false
      return
    }

    if (imgElRef.current.complete && imgElRef.current.naturalWidth > 0) {
      hasValidImage = true
      setInitialsHidden(true)
    }
  }

  function setInitialsHidden(hidden: boolean) {
    if (!initialsElRef.current) {
      return
    }

    initialsElRef.current.classList.toggle("hidden", hidden)
  }

  function randomColor(id: string) {
    const colors = ["#8609ff", "#ca0005", "#328dff", "#00893c", "#9146ff", "#ff5100", "#06f", "#a372ff", "#b08c00", "#00a449", "#050505"]

    return colors[toNum(String(id), 0, colors.length - 1)];
  }

  function toNum(string: string, from: number, to: number) {
    return from + (hashCode(string) % (to - from + 1));
  }

  function hashCode(string: string) {
    let hash = 0;

    for (let i = 0; i < string.length; i += 1) {
      hash = string.charCodeAt(i) + ((hash << 5) - hash)
    }

    return Math.abs(hash)
  }
}

function createModalsView() {
  const store = $Store()
  const el = h("div", {})
  let fileUploadModalView: FileUploadModalView | null = null

  const disconnect = store.lazyConnect(state => state.openModal, update)

  return {
    el,
    dispose
  }

  function dispose() {
    disconnect()
    update(null)
  }

  function update(openModal: Modal | null) {
    document.body.classList.toggle(
      "overflow-hidden",
      Boolean(openModal || store.getState().mediaPreview)
    )


    if (openModal?.type === "file-upload-modal") {
      // enter
      if (!fileUploadModalView) {
        fileUploadModalView = createFileUploadModal({
          modal: openModal
        })
        el.append(fileUploadModalView.el)
      }

      // update
      if (fileUploadModalView) {
        fileUploadModalView.update({
          modal: openModal
        })
      }
    }

    // exit
    if (openModal?.type !== "file-upload-modal" && fileUploadModalView) {
      fileUploadModalView.dispose()
      fileUploadModalView.el.remove()
      fileUploadModalView = null
    }
  }
}

interface FileUploadModalProps {
  modal: FileUploadModal
}

type FileUploadModalView = ReturnType<typeof createFileUploadModal>

function createFileUploadModal(props: FileUploadModalProps) {
  const store = $Store()
  const controller = $Controller()
  const modalRef = Ref<HTMLDivElement>()
  const modalContentRef = Ref<HTMLDivElement>()
  const modalBodyRef = Ref<HTMLDivElement>()
  const sendButtonRef = Ref<HTMLButtonElement>()
  const el = h("div", {
    className: "modal",
    ref: modalRef,
    onclick: onModalClick
  },
    h("div", { className: "modal-content modal-small modal-center p-4", ref: modalContentRef, onclick: onModalContentClick },
      h("div", { className: "mb-2" }, "Send Files"),
      h("button", { className: "modal-close", onclick: onCloseButtonClick },
        CloseIcon({ size: 24 })
      ),
      h("div", { className: "mb-2", ref: modalBodyRef }),
      h("div", { className: "text-right" },
        h("button", {
          className: "btn btn-outline btn-sm",
          ref: sendButtonRef,
          onclick: onSendFiles
        }, "Send")
      )
    )
  )

  return {
    el,
    dispose,
    update,
  }

  function dispose() {
    modalRef.current.onclick = null!
    modalRef.current = null!
    modalContentRef.current.onclick = null!
    modalContentRef.current = null!
    sendButtonRef.current.onclick = null!
    sendButtonRef.current = null!
  }

  function update(props: FileUploadModalProps) {
    if (!modalBodyRef.current) {
      return
    }

    list<File, {
      nameRef: dom.Ref<HTMLDivElement>
      sizeRef: dom.Ref<HTMLDivElement>
    }>({
      target: modalBodyRef.current,
      values: props.modal.files,
      key: (file, index) => String(index),
      enter(ctx) {
        ctx.nameRef = Ref<HTMLDivElement>()
        ctx.sizeRef = Ref<HTMLDivElement>()
        ctx.el = h("div", { className: "mb-2" },
          h("div", { className: "text-primary text-bold", ref: ctx.nameRef }, ctx.value.name),
          h("div", { className: "text-secondary", ref: ctx.sizeRef }, helpers.formatSize(ctx.value.size, true))
        )
      },
      update(ctx) {
        ctx.nameRef.current.innerText = ctx.value.name
        ctx.sizeRef.current.innerText = helpers.formatSize(ctx.value.size, true)
      },
      exit(ctx) {
        ctx.nameRef.current = null!
        ctx.sizeRef.current = null!
        ctx.el.remove()
      }
    })
  }

  function onModalClick(event: Event) {
    event.stopPropagation()

    store.dispatch({ openModal: null })
  }

  function onCloseButtonClick() {
    store.dispatch({ openModal: null })
  }

  function onModalContentClick(event: Event) {
    event.stopPropagation()
  }

  function onSendFiles() {
    for (const file of props.modal.files) {
      controller.sendFileMessage(props.modal.chatId, file)
    }

    store.dispatch({ openModal: null })
  }
}

interface ProgressButton {
  el: HTMLButtonElement
  dispose(): void
  update(nextProps: ProgressButtonNextProps): void
}

interface ProgressButtonProps {
  ref: dom.Ref<ProgressButton>
  progress: number
  size: number
  onClick(): void
}

interface ProgressButtonNextProps {
  progress: number
}

export function createProgressButton(props: ProgressButtonProps) {
  const circleRef = Ref<SVGCircleElement>()
  const el = h("button", { className: "progress-button", onclick: props.onClick },
    LoaderIcons({
      circleRef,
      size: props.size
    })
  )

  updateCircle(props.progress)

  return props.ref.current = {
    el,
    dispose,
    update
  }

  function dispose() {
    el.onclick = null!
    circleRef.current = null!
  }

  function update(nextProps: ProgressButtonNextProps) {
    if (nextProps.progress !== props.progress) {
      updateCircle(nextProps.progress)
    }

    Object.assign(props, nextProps)
  }

  function updateCircle(progress: number) {
    const dasharray = 2 * Math.PI * LOADER_ICONS_R;
    const dashoffset = Math.min(dasharray, Math.max(0, dasharray - dasharray * progress))

    circleRef.current.setAttribute("stroke-dashoffset", String(dashoffset))
  }
}

interface IconProps {
  class?: string
  size?: string | number
  ref?: dom.Ref<SVGSVGElement>
}

function SendIcon(props?: IconProps) {
  return svg("svg", {
    class: props?.class ?? "",
    fill: "currentColor",
    width: props?.size ?? 24,
    height: props?.size ?? 24,
    viewBox: "0 -960 960 960",
    ref: props?.ref
  },
    svg("path", {
      d: "M120-160v-240l320-80-320-80v-240l760 320-760 320Z"
    })
  )
}

function CaretDownFillIcon(props?: IconProps) {
  return svg("svg", {
    class: props?.class ?? "",
    fill: "currentColor",
    width: props?.size ?? 16,
    height: props?.size ?? 16,
    viewBox: "0 0 16 16",
    ref: props?.ref
  },
    svg("path", {
      "fill-rule": "evenodd",
      d: "M7.247 11.14L2.451 5.658C1.885 5.013 2.345 4 3.204 4h9.592a1 1 0 0 1 .753 1.659l-4.796 5.48a1 1 0 0 1-1.506 0z"
    })
  )
}

function CloseIcon(props?: IconProps) {
  return svg("svg", {
    class: props?.class ?? "",
    fill: "currentColor",
    width: props?.size || 48,
    height: props?.size || 48,
    viewBox: "0 96 960 960",
    ref: props?.ref
  },
    svg("path", {
      d: "m249 849-42-42 231-231-231-231 42-42 231 231 231-231 42 42-231 231 231 231-42 42-231-231-231 231Z"
    })
  )
}

function ArrowBackIcon(props?: IconProps) {
  return svg("svg", {
    class: props?.class ?? "",
    fill: "currentColor",
    width: props?.size || 48,
    height: props?.size || 48,
    viewBox: "0 96 960 960",
    ref: props?.ref
  },
    svg("path", {
      d: "M480 896 160 576l320-320 42 42-248 248h526v60H274l248 248-42 42Z"
    })
  )
}

function ClockIcon(props?: IconProps) {
  return svg("svg", {
    class: props?.class ?? "",
    fill: "currentColor",
    width: props?.size || 48,
    height: props?.size || 48,
    viewBox: "0 0 16 16",
    ref: props?.ref
  },
    svg("path", {
      "fill-rule": "evenodd",
      d: "M8 15A7 7 0 1 0 8 1a7 7 0 0 0 0 14zm8-7A8 8 0 1 1 0 8a8 8 0 0 1 16 0z"
    }),
    svg("path", {
      "fill-rule": "evenodd",
      d: "M7.5 3a.5.5 0 0 1 .5.5v5.21l3.248 1.856a.5.5 0 0 1-.496.868l-3.5-2A.5.5 0 0 1 7 9V3.5a.5.5 0 0 1 .5-.5z"
    })
  )
}

function CheckIcon(props?: IconProps) {
  return svg("svg", {
    class: props?.class ?? "",
    fill: "currentColor",
    width: props?.size || 48,
    height: props?.size || 48,
    viewBox: "0 0 16 16",
    ref: props?.ref
  },
    svg("path", {
      "fill-rule": "evenodd",
      d: "M13.854 3.646a.5.5 0 0 1 0 .708l-7 7a.5.5 0 0 1-.708 0l-3.5-3.5a.5.5 0 1 1 .708-.708L6.5 10.293l6.646-6.647a.5.5 0 0 1 .708 0z"
    })
  )
}

function CheckAllIcon(props?: IconProps) {
  return svg("svg", {
    class: props?.class ?? "",
    fill: "currentColor",
    width: props?.size || 48,
    height: props?.size || 48,
    viewBox: "0 0 16 16",
    ref: props?.ref
  },
    svg("path", {
      "fill-rule": "evenodd",
      d: "M12.354 3.646a.5.5 0 0 1 0 .708l-7 7a.5.5 0 0 1-.708 0l-3.5-3.5a.5.5 0 1 1 .708-.708L5 10.293l6.646-6.647a.5.5 0 0 1 .708 0z"
    }),
    svg("path", {
      "fill-rule": "evenodd",
      d: "M6.25 8.043l-.896-.897a.5.5 0 1 0-.708.708l.897.896.707-.707zm1 2.414l.896.897a.5.5 0 0 0 .708 0l7-7a.5.5 0 0 0-.708-.708L8.5 10.293l-.543-.543-.707.707z"
    })
  )
}

function AttachIcon(props?: IconProps) {
  return svg("svg", {
    class: props?.class ?? "",
    fill: "currentColor",
    width: props?.size || 24,
    height: props?.size || 24,
    viewBox: "0 0 512 512",
    ref: props?.ref
  },
    svg("path", {
      "fill-rule": "evenodd",
      fill: "none",
      stroke: "currentColor",
      "stroke-linecap": "round",
      "stroke-miterlimit": "10",
      "stroke-width": "32",
      d: "M216.08 192v143.85a40.08 40.08 0 0080.15 0l.13-188.55a67.94 67.94 0 10-135.87 0v189.82a95.51 95.51 0 10191 0V159.74"
    }),
  )
}

function LoaderIcons(props?: IconProps & {
  circleRef?: dom.Ref<SVGCircleElement>
}) {
  return svg("svg", {
    class: props?.class ?? "",
    fill: "currentColor",
    width: props?.size || 24,
    height: props?.size || 24,
    viewBox: "0 0 24 24",
    ref: props?.ref
  },
    svg("path", {
      fill: "currentColor",
      stroke: "none",
      d: "M8.43078 16.2154L12 12.6462L15.5692 16.2154L16.2154 15.5692L12.6462 12L16.2154 8.43078L15.5692 7.7846L12 11.3538L8.43078 7.7846L7.7846 8.43078L11.3538 12L7.7846 15.5692L8.43078 16.2154Z"
    }),
    svg("circle", {
      ref: props?.circleRef,
      cx: "12",
      cy: "12",
      r: `${LOADER_ICONS_R}`,
      stroke: "currentColor",
      "stroke-dasharray": "53.40707511102649",
      "stroke-dashoffset": "50.40707511102649",
      transform: "rotate(-90, 12, 12)",
      fill: "none",
    })
  )
}

function FileEarmarkIcon(props?: IconProps) {
  return svg("svg", {
    class: props?.class ?? "",
    fill: "currentColor",
    width: props?.size || 24,
    height: props?.size || 24,
    viewBox: "0 0 16 16",
    ref: props?.ref
  },
    svg("path", {
      fill: "currentColor",
      d: "M4 0h5.5v1H4a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V4.5h1V14a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V2a2 2 0 0 1 2-2z"
    }),
    svg("path", {
      fill: "currentColor",
      d: "M9.5 3V0L14 4.5h-3A1.5 1.5 0 0 1 9.5 3z"
    })
  )
}

function ChannelIcon(channel: Channel | undefined): SVGSVGElement | undefined {
  if (!channel || channel === "chat_widget") {
    return
  }

  const icon = channel === "telegram"
    ? TelegramIcon({ size: 16 })
    : InstagramIcon({ size: 16 })
  const label = getChannelLabel(channel)

  icon.setAttribute("role", "img")
  icon.setAttribute("aria-label", label)
  icon.prepend(svg("title", {}, label))

  return icon
}

function TelegramIcon(props?: IconProps) {
  return svg("svg", {
    class: props?.class ?? "",
    fill: "currentColor",
    width: props?.size ?? 24,
    height: props?.size ?? 24,
    viewBox: "0 0 640 640",
    ref: props?.ref
  },
    svg("path", {
      d: "M320 72C183 72 72 183 72 320C72 457 183 568 320 568C457 568 568 457 568 320C568 183 457 72 320 72zM435 240.7C431.3 279.9 415.1 375.1 406.9 419C403.4 437.6 396.6 443.8 390 444.4C375.6 445.7 364.7 434.9 350.7 425.7C328.9 411.4 316.5 402.5 295.4 388.5C270.9 372.4 286.8 363.5 300.7 349C304.4 345.2 367.8 287.5 369 282.3C369.2 281.6 369.3 279.2 367.8 277.9C366.3 276.6 364.2 277.1 362.7 277.4C360.5 277.9 325.6 300.9 258.1 346.5C248.2 353.3 239.2 356.6 231.2 356.4C222.3 356.2 205.3 351.4 192.6 347.3C177.1 342.3 164.7 339.6 165.8 331C166.4 326.5 172.5 322 184.2 317.3C256.5 285.8 304.7 265 328.8 255C397.7 226.4 412 221.4 421.3 221.2C423.4 221.2 427.9 221.7 430.9 224.1C432.9 225.8 434.1 228.2 434.4 230.8C434.9 234 435 237.3 434.8 240.6z"
    })
  )
}

function InstagramIcon(props?: IconProps) {
  return svg("svg", {
    class: props?.class ?? "",
    fill: "currentColor",
    width: props?.size ?? 24,
    height: props?.size ?? 24,
    viewBox: "0 0 640 640",
    ref: props?.ref
  },
    svg("path", {
      d: "M320.3 205C256.8 204.8 205.2 256.2 205 319.7C204.8 383.2 256.2 434.8 319.7 435C383.2 435.2 434.8 383.8 435 320.3C435.2 256.8 383.8 205.2 320.3 205zM319.7 245.4C360.9 245.2 394.4 278.5 394.6 319.7C394.8 360.9 361.5 394.4 320.3 394.6C279.1 394.8 245.6 361.5 245.4 320.3C245.2 279.1 278.5 245.6 319.7 245.4zM413.1 200.3C413.1 185.5 425.1 173.5 439.9 173.5C454.7 173.5 466.7 185.5 466.7 200.3C466.7 215.1 454.7 227.1 439.9 227.1C425.1 227.1 413.1 215.1 413.1 200.3zM542.8 227.5C541.1 191.6 532.9 159.8 506.6 133.6C480.4 107.4 448.6 99.2 412.7 97.4C375.7 95.3 264.8 95.3 227.8 97.4C192 99.1 160.2 107.3 133.9 133.5C107.6 159.7 99.5 191.5 97.7 227.4C95.6 264.4 95.6 375.3 97.7 412.3C99.4 448.2 107.6 480 133.9 506.2C160.2 532.4 191.9 540.6 227.8 542.4C264.8 544.5 375.7 544.5 412.7 542.4C448.6 540.7 480.4 532.5 506.6 506.2C532.8 480 541 448.2 542.8 412.3C544.9 375.3 544.9 264.5 542.8 227.5zM495 452C487.2 471.6 472.1 486.7 452.4 494.6C422.9 506.3 352.9 503.6 320.3 503.6C287.7 503.6 217.6 506.2 188.2 494.6C168.6 486.8 153.5 471.7 145.6 452C133.9 422.5 136.6 352.5 136.6 319.9C136.6 287.3 134 217.2 145.6 187.8C153.4 168.2 168.5 153.1 188.2 145.2C217.7 133.5 287.7 136.2 320.3 136.2C352.9 136.2 423 133.6 452.4 145.2C472 153 487.1 168.1 495 187.8C506.7 217.3 504 287.3 504 319.9C504 352.5 506.7 422.6 495 452z"
    })
  )
}

type AgentListItem = ReturnType<typeof AgentListItem>

function AgentListItem(agent: v35.conf.Agent, selected: boolean) {
  const controller = $Controller()
  const avatarRef = dom.createRef<AvatarView>()
  const el = h("div", {
    className: helpers.cx("chats-list-item", { selected }),
    ariaPressed: String(selected),
    onclick: function () {
      controller.selectAgent(agent.id)
    }
  },
    h("div", { className: "chat-list-item-avatar" },
      AvatarView({
        id: agent.id,
        size: 36,
        alt: agent.name,
        src: agent.avatar_path,
        ref: avatarRef,
      }).el
    ),
    h("div", { className: "chat-item-caption" },
      h("div", { className: "chat-item-title" }, agent.name),
      h("div", { className: "chat-item-subtitle" }, agent.job_title || "")
    )
  )

  return {
    el,
    update(agent: v35.conf.Agent, selected: boolean) {
      el.classList.toggle("selected", selected)
      el.ariaPressed = String(selected)
      avatarRef.current.update({
        id: agent.id,
        size: 36,
        alt: agent.name,
        src: agent.avatar_path,
      })
    },
    dispose: function () {
      avatarRef.current.dispose()
      avatarRef.current = null!
      el.onclick = null!
      el.remove()
    }
  }
}

export function AgentsChatsList() {
  const controller = $Controller()
  const emptyStateRef = dom.createRef<HTMLDivElement>()
  const loaderRef = dom.createRef<HTMLDivElement>()
  const errorRef = dom.createRef<HTMLDivElement>()
  const errorMessageRef = dom.createRef<HTMLDivElement>()
  const agentsListRef = dom.createRef<HTMLDivElement>()
  const el = h("div", { className: "chats-list" },
    h("div", { className: "p-4 text-center text-secondary", ref: emptyStateRef }, "No agents found."),
    h("div", { className: "p-4 text-center text-secondary", ref: loaderRef }, "Loading agents…"),
    h("div", { className: "p-4 text-center", ref: errorRef },
      h("div", { ref: errorMessageRef }),
      h("button", {
        className: "btn btn-outline",
        onclick() {
          controller.maybeSyncAgents()
        }
      }, "Retry")
    ),
    h("div", { className: "agents-list", ref: agentsListRef }),
  )
  const disconnect = $Store().connect(function (state) {
    return {
      agents: state.agents,
      agentsStatus: state.agentsStatus,
      agentsError: state.agentsError,
      routingStatuses: state.routingStatuses,
      selectedAgentId: state.selectedAgentId,
      myProfileId: state.myProfile?.id,
    }
  }, function render(props) {
    dom.toggleEl(loaderRef.current, props.agentsStatus === "loading" || props.agentsStatus === "unknown")
    dom.toggleEl(errorRef.current, props.agentsStatus === "error")
    dom.toggleEl(emptyStateRef.current, props.agentsStatus === "loaded" && props.agents.length === 0)
    dom.toggleEl(agentsListRef.current, props.agentsStatus === "loaded" && props.agents.length > 0)

    const agents = helpers.sortAgents(props.agents, props.routingStatuses).filter(function (agent) {
      return agent.id !== props.myProfileId
    })

    renderAgentsList(agents, props.selectedAgentId)

    errorMessageRef.current.textContent = props.agentsError
  })

  function renderAgentsList(agents: v35.conf.Agent[], selectedAgentId: string | null) {
    list<v35.conf.Agent, {
      view: AgentListItem
    }>({
      target: agentsListRef.current,
      values: agents,
      key(agent) {
        return agent.id
      },
      enter(ctx) {
        ctx.view = AgentListItem(ctx.value, ctx.value.id === selectedAgentId)
        ctx.el = ctx.view.el
      },
      update(ctx) {
        ctx.view.update(ctx.value, ctx.value.id === selectedAgentId)
      },
      exit(ctx) {
        ctx.view.dispose()
        ctx.view = null!
      },
    })
  }

  return {
    el,
    dispose: function () {
      disconnect()
      emptyStateRef.current = null!
      loaderRef.current = null!
      errorRef.current = null!
      errorMessageRef.current = null!
      agentsListRef.current = null!
      el.remove()
    }
  }
}

export type AgentChatView = ReturnType<typeof AgentChatView>

export function AgentChatView(agentId: string) {
  const avatarRef = dom.createRef<AvatarView>()
  const titleRef = dom.createRef<HTMLDivElement>()
  const subtitleRef = dom.createRef<HTMLDivElement>()
  const el = h("div", { className: "chat" },
    h("div", { className: "chat-feed" },
      h("div", { className: "chat-header" },
        h("div", { className: "chat-header-avatar" },
          AvatarView({
            id: agentId,
            size: 36,
            alt: agentId,
            ref: avatarRef,
          }).el
        ),
        h("div", { className: "chat-header-details" },
          h("div", { className: "text-primary text-ellipsis", ref: titleRef }, agentId),
          h("div", { className: "text-secondary text-ellipsis", ref: subtitleRef }, agentId)
        )
      ),
      h("div", { className: "chat-body" },
        h("div", { className: "sticky-center" }, "Private conversations between agents are coming soon.")
      )
    )
  )

  const disconnect = $Store().connect(function (state) {
    return {
      agents: state.agents,
    }
  }, function (props) {
    const agent = props.agents.find(function (agent) {
      return agent.id === agentId
    })

    if (agent) {
      titleRef.current.textContent = agent.name;
      subtitleRef.current.textContent = agent.job_title || ""
      avatarRef.current.update({
        id: agent.id,
        size: 36,
        alt: agent.name,
        src: agent.avatar_path,
      })
    }
  })

  return {
    el,
    dispose: function () {
      disconnect()
      avatarRef.current.dispose()
      avatarRef.current = null!
      el.remove()
    },
    hide() {
      el.classList.add("hidden")
    },
    show() {
      el.classList.remove("hidden")
    }
  }
}
