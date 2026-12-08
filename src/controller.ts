import {
  createInjector,
  ErrorWithType,
  getActiveThread,
  getIncompleteThreadIds
} from "./helpers.js"
import {
  ChatRouter,
  ChatTransition,
  createLock,
  Notifications,
  ProgressSignal
} from "./services.js"
import { Store } from "./store.js"
import type * as types from "./types.js"
import * as helpers from "./helpers.js"
import { accounts, v35, v36 } from "./livechat-api.js"
import { createRef } from "./dom.js"
import { mergeChats } from "./helpers.js"
import { api } from "./api.js"

export const $Controller = createInjector<Controller>()

export type Controller = ReturnType<typeof createController>

export type ControllerOptions = {
  store: Store
  chatRouter: ChatRouter
  notifications: Notifications
  clientId: string
  redirectUrl: string
}

export function createController(options: ControllerOptions) {
  const { store, chatRouter, notifications } = options
  const chatRouteListener = chatRouter.onChatRouteChange(onChatRouteChange)
  const chatUserFinder = helpers.createChatUserFinder(50)
  const chatSearchInputRef = createRef<HTMLInputElement>()
  const visibleChatViewRef = createRef<{
    highlightEvent(eventId: string): void
  }>()
  let agentsRequest: Promise<void> | null = null
  const cannedResponsesSyncs = new Map<number, Promise<void>>()
  let searchAbortController: AbortController | null = null
  let autoReconnect = true
  let reconnectAttempts = 0
  let reconnectTimerId: number
  let rtm: v35.agent.RTM2 | null = null

  document.addEventListener("paste", onPaste)

  return {
    chatSearchInputRef,
    visibleChatViewRef,
    assignChatToMe,
    cancelSearch,
    connect,
    authorize,
    deactivateChat,
    deleteRecentSearchQuery,
    dispose,
    getCurrentChatRoute,
    logout,
    maybeLoadMoreArchivedChats,
    maybeLoadMoreInactiveChats,
    maybeLoadMorePinnedChats,
    maybeMarkEventsAsSeen,
    maybeParseUserAgent,
    maybeSyncArchivedChats,
    maybeSyncChatGap,
    maybeSyncInactiveChats,
    maybeSyncPinnedChats,
    pickChatFromQueue,
    search,
    selectChat,
    selectAgent,
    maybeSyncAgents,
    selectedChatFolder,
    selectSearchResult,
    sendFileMessage,
    sendTextMessage,
    setRoutingStatus,
    startChat,
    startSuperviseChat,
    syncAgents,
    syncGroups,
    maybeSyncGroups,
    takeOverChat,
    toggleDetailsSection,
    toggleRoutingStatus,
    transferChat,
    unpinChat,
    updateAndFocusChatSearchInput,
  }

  function dispose() {
    document.removeEventListener("paste", onPaste)
    rtm?.close()
    chatUserFinder.dispose()
    chatRouteListener()
  }

  function logout() {
    // auth.removeCredentials()
    location.replace(accounts.getAccountsUrl({
      path: "signout",
      response_type: "code",
      client_id: options.clientId,
      redirect_uri: options.redirectUrl,
    }))
  }

  function connect() {
    if (rtm) {
      rtm.close()
    }

    clearTimeout(reconnectTimerId)

    reconnectAttempts++

    const organization_id = store.getState()?.credentials?.organization_id || ""

    store.dispatch({
      networkStatus: "connecting"
    })

    rtm = new v35.agent.RTM2(`wss://api.livechatinc.com/v3.5/agent/rtm/ws?organization_id=${organization_id}`)
    rtm.onopen = onOpen
    rtm.onpush = onPush
    rtm.onclose = onClose
  }

  function scheduleConnect() {
    const maxTimeout = 5_000
    const wait = Math.min(100 * 2 ** reconnectAttempts, maxTimeout)

    reconnectTimerId = window.setTimeout(connect, wait)
  }

  async function onOpen() {
    if (!rtm) {
      return
    }

    try {
      const timezone = getTimezone()
      const token = await getAccessToken()
      const initState = await rtm.login({
        token: `Bearer ${token}`,
        timezone,
        customer_monitoring_level: "highest_available",
        reconnect: true,
        // pushes: {
        //   "3.6": [
        //     "agent_approved",
        //     "agent_created",
        //     "agent_deleted",
        //     "agent_suspended",
        //     "agent_unsuspended",
        //     "agent_updated",
        //     "bot_created",
        //     "bot_deleted",
        //     "bot_updated",
        //     "chat_access_updated",
        //     "chat_deactivated",
        //     "chat_transferred",
        //     "customer_left",
        //     "customer_page_updated",
        //     "customer_updated",
        //     "event_properties_deleted",
        //     "event_properties_updated",
        //     "events_marked_as_seen",
        //     "group_created",
        //     "group_deleted",
        //     "groups_status_updated",
        //     "group_updated",
        //     "incoming_chat",
        //     "incoming_customer",
        //     "incoming_customers",
        //     "incoming_multicast",
        //     "incoming_sneak_peek",
        //     "queue_positions_updated",
        //     "routing_status_set",
        //     "thread_properties_deleted",
        //     "thread_properties_updated",
        //     "thread_tagged",
        //     "thread_untagged",
        //     "user_added_to_chat",
        //     "user_removed_from_chat",
        //     "incoming_event",
        //     // "event_deleted",
        //     // "thread_summary_set"
        //   ]
        // },
        application: {
          name: "LiteChat for LiveChat",
          version: "0.0.1"
        },
      })

      const state = store.getState()
      const chatIds = helpers.unique(
        Array.from(state.chats.keys()),
        initState.chats_summary.map(c => c.id)
      )
      const transitions = startChatTransitions(chatIds)

      store.dispatch({
        networkStatus: "updating"
      })

      store.setInitialState(
        initState.chats_summary,
        initState.license,
        initState.my_profile
      )

      transitions.commit()

      restoreSelectedChat().catch(function (err) {
        console.warn(err)
      })

      const [pinnedChatsErr] = await helpers.go(maybeSyncPinnedChats())

      if (pinnedChatsErr) {
        console.error(pinnedChatsErr)
      }

      const [routingStatusesErr] = await helpers.go(syncRoutingStatuses())

      if (routingStatusesErr) {
        console.error(routingStatusesErr)
      }

      store.dispatch({
        networkStatus: "online"
      })
    }
    catch (err) {
      if (helpers.isAuthenticationError(err)) {
        return authorize()
      }

      console.error(err)

      scheduleConnect()
    }
  }

  function onClose() {
    chatRouter.reset()

    store.dispatch({
      networkStatus: "offline"
    })

    if (autoReconnect) {
      scheduleConnect()
    }
  }

  function onPush(push: v35.agent.Pushes) {
    chatRouter.tick()

    switch (push.action) {
      // Chats
      case "incoming_chat":
        return onIncomingChat(push)
      case "chat_deactivated":
        return onChatDeactivated(push)

      // Chat access
      case "chat_access_updated":
        return onChatAccessUpdated(push)
      case "chat_transferred":
        return onChatTransferred(push)

      // Chat users
      case "user_added_to_chat":
        return onUserAddedToChat(push)
      case "user_removed_from_chat":
        return onUserRemovedFromChat(push)

      // Events
      case "incoming_event":
        return onIncomingEvent(push)
      // case "event_updated":
      //   return handleEventUpdated(push)
      // case "incoming_rich_message_postback":
      //   return handleIncoming_rich_message_postback(push)

      // Properties
      case "chat_properties_updated":
        return onChatPropertiesUpdated(push)
      // case "chat_properties_deleted":
      //   return handle_chat_properties_deleted(push)
      // case "thread_properties_updated":
      //   return handle_thread_properties_updated(push)
      // case "thread_properties_deleted":
      //   return handle_thread_properties_deleted(push)
      // case "event_properties_updated":
      //   return handle_event_properties_updated(push)
      // case "event_properties_deleted":
      //   return handle_event_properties_deleted(push)

      // Thread tags
      // case "thread_tagged":
      //   return handle_thread_tagged(push)
      // case "thread_untagged":
      //   return handle_thread_untagged(push)

      // Customers
      // case "customer_visit_started":
      //   return handle_customer_visit_started(push)
      // case "customer_created":
      //   return handle_customer_created(push)
      case "incoming_customers":
        return onIncomingCustomers(push)
      case "incoming_customer":
        return onIncomingCustomer(push)
      case "customer_updated":
        return onCustomerUpdated(push)
      // case "customer_page_updated":
      //   return handle_customer_page_updated(push)
      // case "customer_banned":
      //   return handle_customer_banned(push)
      // case "customer_visit_ended":
      //   return handle_customer_visit_ended(push)

      // Status
      case "groups_status_updated":
        return onGroupsStatusUpdated(push)
      case "routing_status_set":
        return onRoutingStatusSet(push)
      // case "agent_disconnected":
      //   return handle_agent_disconnected()

      // Other
      case "events_marked_as_seen":
        return onEventsMarkedAsSeen(push)
      case "incoming_sneak_peek":
        return handleIncomingSneakPeek(push)
      // case "incoming_typing_indicator":
      //   return handle_incoming_typing_indicator(push)
      case "incoming_multicast":
        return handleIncomingMulticast(push)
      // case "chat_unfollowed":
      //   return handle_chat_unfollowed(push)
      case "queue_positions_updated":
        return handleQueuePositionsUpdated(push)

    }

    console.log("unhandled push", push);
  }

  function onIncomingChat(push: v35.agent.IncomingChat) {
    const t = startChatTransition(push.payload.chat.id)

    store.setIncomingChat(push.payload.chat)

    t.commit(push.payload.requester_id)
  }

  function onChatTransferred(push: v35.agent.ChatTransferred) {
    const t = startChatTransition(push.payload.chat_id)

    store.setChatTransferred({
      chatId: push.payload.chat_id,
      threadId: push.payload.thread_id,
      groupIds: push.payload.transferred_to.group_ids,
      agentsIds: push.payload.transferred_to.agent_ids,
      queue: push.payload.queue
    })

    t.commit(push.payload.requester_id)
  }

  function onChatAccessUpdated(push: v35.agent.ChatAccessUpdated) {
    const transition = startChatTransition(push.payload.id)

    store.dispatch(function (state) {
      const chats = new Map(state.chats)
      const chat = chats.get(push.payload.id)

      if (!chat) {
        return
      }

      chats.set(push.payload.id, {
        ...chat,
        access: push.payload.access
      })

      return { chats }
    })

    transition.commit()
  }

  function onUserAddedToChat(push: v35.agent.UserAddedToChat) {
    const transition = startChatTransition(push.payload.chat_id)

    store.dispatch(function (state) {
      const chats = new Map(state.chats)
      const chat = chats.get(push.payload.chat_id)

      if (!chat) {
        return
      }

      const users = helpers.mapBy(chat.users, "id")

      users.set(push.payload.user.id, push.payload.user)
      chats.set(push.payload.chat_id, {
        ...chat,
        users: Array.from(users.values())
      })

      return { chats }
    })

    transition.commit(push.payload.requester_id)
  }

  function onUserRemovedFromChat(push: v35.agent.UserRemovedFromChat) {
    const transition = startChatTransition(push.payload.chat_id)

    store.dispatch(function (state) {
      const chats = new Map(state.chats)
      const chat = chats.get(push.payload.chat_id)

      if (!chat) {
        return
      }
      const users = helpers.mapBy(chat.users, "id")
      const user = users.get(push.payload.user_id)

      if (!user) {
        return
      }

      users.set(user.id, {
        ...user,
        present: false
      })

      chats.set(push.payload.chat_id, {
        ...chat,
        users: Array.from(users.values())
      })

      return { chats }
    })

    transition.commit(push.payload.requester_id)
  }

  function onChatDeactivated(push: v35.agent.ChatDeactivated) {
    const chatTransition = startChatTransition(push.payload.chat_id)

    store.deactivateChat(push.payload.chat_id, push.payload.thread_id)

    chatTransition.commit(push.payload.user_id)
  }

  function onIncomingEvent(push: v35.agent.IncomingEvent) {
    const { chat_id, thread_id, event } = push.payload

    store.dispatch(function (state) {
      const sneakPeeks = new Map(state.sneakPeeks)
      const chats = new Map(state.chats)
      let chat = chats.get(chat_id)

      if (chat) {
        if (event.custom_id && state.messageStatuses.has(event.custom_id)) {
          chat = helpers.updateEventByCustomId(chat, thread_id, event.custom_id, function () {
            return event
          })
        }
        else {
          chat = helpers.updateThread(chat, thread_id, function (thread) {
            return {
              ...thread,
              events: helpers.mergeEvents(thread.events, [event])
            }
          })
        }

        chats.set(chat_id, chat)
      }

      sneakPeeks.delete(chat_id)

      return {
        sneakPeeks,
        chats
      }
    })

    const state = store.getState()

    if (event.type !== "system_message" && event.author_id && event.author_id !== state.myProfile?.id) {
      const chatRoute = getChatRoute(chat_id)

      if (chatRoute === "my" || chatRoute === "supervised") {
        const chat = state.chats.get(chat_id)
        const user = chat ? helpers.getChatRecipient(chat.users) : null
        const title = user?.name ?? "Visitor"
        const body = helpers.stringifyChatEntity(event)

        notifications.show(title, {
          body,
          onclick() {
            selectChat(chat_id)
          }
        })
      }
    }
  }

  function onChatPropertiesUpdated(push: v35.agent.ChatPropertiesUpdated) {
    const { chat_id, properties } = push.payload
    const transition = startChatTransition(chat_id)

    store.dispatch(function (state) {
      const chats = new Map(state.chats)
      const chat = chats.get(chat_id)

      if (!chat) {
        return state
      }

      chats.set(chat_id, {
        ...chat,
        properties: helpers.mergeChatProperties(chat.properties, properties)
      })

      return { chats }
    })

    transition.commit()
  }

  function onIncomingCustomers(push: v35.agent.IncomingCustomers) {
    upsertMonitoredCustomers(push.payload.customers, push.payload.customer_monitoring_level)
  }

  function onIncomingCustomer(push: v35.agent.IncomingCustomer) {
    upsertMonitoredCustomers([push.payload])
  }

  function onCustomerUpdated(push: v35.agent.CustomerUpdated) {
    upsertMonitoredCustomers([push.payload])
  }

  function onRoutingStatusSet(push: v35.agent.RoutingStatusSet) {
    store.dispatch(function (state) {
      return {
        routingStatuses: new Map(state.routingStatuses).set(push.payload.agent_id, push.payload.status)
      }
    })
  }

  function onGroupsStatusUpdated(push: v35.agent.GroupsStatusUpdated) {
    const statuses = new Map(push.payload.groups.map(function (group) {
      return [group.id, group.status] as const
    }))

    if (statuses.size === 0) {
      return
    }

    store.dispatch(function (state) {
      if (state.groups.length === 0) {
        return
      }

      let changed = false
      const groups = state.groups.map(function (group) {
        const status = statuses.get(group.id)

        if (!status || group.routing_status === status) {
          return group
        }

        changed = true

        return {
          ...group,
          routing_status: status
        }
      })

      if (!changed) {
        return
      }

      return { groups }
    })
  }

  function onEventsMarkedAsSeen(push: v35.agent.EventsMarkedAsSeen) {
    store.dispatch(function (state) {
      const chats = new Map(state.chats)
      const chat = chats.get(push.payload.chat_id)

      if (!chat) {
        return
      }

      chats.set(push.payload.chat_id, helpers.updateUser(chat, push.payload.user_id, function (user) {
        return { ...user, events_seen_up_to: push.payload.seen_up_to }
      }))

      return { chats }
    })
  }

  function upsertMonitoredCustomers(
    customersToUpsert: v35.agent.PartialMonitoredCustomer[],
    customerMonitoringLevel?: v35.agent.CustomerPushLevel
  ) {
    if (customersToUpsert.length === 0 && customerMonitoringLevel === undefined) {
      return
    }

    store.dispatch(function (state) {
      let chats = state.chats
      const monitoredCustomers = new Map(state.monitoredCustomers)

      for (const incomingCustomer of customersToUpsert) {
        const currentCustomer = monitoredCustomers.get(incomingCustomer.id)
        const mergedCustomer = mergeMonitoredCustomer(currentCustomer, incomingCustomer)

        monitoredCustomers.set(mergedCustomer.id, mergedCustomer)
        chats = mergeMonitoredCustomerIntoChats(chats, mergedCustomer)
      }

      const nextState: {
        monitoredCustomers: Map<string, v35.agent.PartialMonitoredCustomer>
        customerMonitoringLevel?: v35.agent.CustomerPushLevel
        chats?: Map<string, v35.agent.Chat>
      } = {
        monitoredCustomers
      }

      if (customerMonitoringLevel !== undefined) {
        nextState.customerMonitoringLevel = customerMonitoringLevel
      }

      if (chats !== state.chats) {
        nextState.chats = chats
      }

      return nextState
    })
  }

  function mergeMonitoredCustomer(
    currentCustomer: v35.agent.PartialMonitoredCustomer | undefined,
    incomingCustomer: v35.agent.PartialMonitoredCustomer
  ): v35.agent.PartialMonitoredCustomer {
    return {
      ...currentCustomer,
      ...incomingCustomer,
      id: incomingCustomer.id,
      type: "customer"
    }
  }

  function mergeMonitoredCustomerIntoChats(
    chats: Map<string, v35.agent.Chat>,
    incomingCustomer: v35.agent.PartialMonitoredCustomer
  ) {
    let nextChats: Map<string, v35.agent.Chat> | null = null

    for (const [chatId, chat] of chats) {
      let updatedChatUsers: v35.agent.User[] | null = null

      for (let i = 0; i < chat.users.length; i++) {
        const user = chat.users[i]

        if (user.type !== "customer" || user.id !== incomingCustomer.id) {
          continue
        }

        const updatedUser = mergeIncomingCustomerIntoUser(user, incomingCustomer)

        if (updatedUser === user) {
          continue
        }

        if (!updatedChatUsers) {
          updatedChatUsers = chat.users.concat()
        }

        updatedChatUsers[i] = updatedUser
      }

      if (!updatedChatUsers) {
        continue
      }

      if (!nextChats) {
        nextChats = new Map(chats)
      }

      nextChats.set(chatId, {
        ...chat,
        users: updatedChatUsers
      })
    }

    return nextChats ?? chats
  }

  function mergeIncomingCustomerIntoUser(
    user: v35.agent.Customer,
    incomingCustomer: v35.agent.PartialMonitoredCustomer
  ): v35.agent.Customer {
    let nextUser = user

    if (incomingCustomer.name !== undefined && incomingCustomer.name !== nextUser.name) {
      nextUser = { ...nextUser, name: incomingCustomer.name }
    }

    if (incomingCustomer.email !== undefined && incomingCustomer.email !== nextUser.email) {
      nextUser = { ...nextUser, email: incomingCustomer.email }
    }

    if (incomingCustomer.email_verified !== undefined && incomingCustomer.email_verified !== nextUser.email_verified) {
      nextUser = { ...nextUser, email_verified: incomingCustomer.email_verified }
    }

    if (incomingCustomer.created_at !== undefined && incomingCustomer.created_at.getTime() !== nextUser.created_at.getTime()) {
      nextUser = { ...nextUser, created_at: incomingCustomer.created_at }
    }

    if (incomingCustomer.visit !== undefined && incomingCustomer.visit !== nextUser.last_visit) {
      nextUser = { ...nextUser, last_visit: incomingCustomer.visit }
    }

    if (incomingCustomer.statistics !== undefined && incomingCustomer.statistics !== nextUser.statistics) {
      nextUser = { ...nextUser, statistics: incomingCustomer.statistics }
    }

    if (incomingCustomer.online !== undefined && incomingCustomer.online !== nextUser.present) {
      nextUser = { ...nextUser, present: incomingCustomer.online }
    }

    return nextUser
  }

  function handleIncomingSneakPeek(push: v35.agent.IncomingSneakPeek) {
    const chatId = String(push?.payload?.chat_id)
    const sneakPeek = v35.agent.parseSneakPeek(push?.payload?.sneak_peek)

    store.dispatch(function (state) {
      return {
        sneakPeeks: new Map(state.sneakPeeks).set(chatId, sneakPeek)
      }
    })
  }

  function handleIncomingMulticast(push: v35.agent.IncomingMulticast) {
    const payload = push.payload

    if (payload.type === "lc2" && payload.content.name === "canned_response_add") {
      const groupId = payload.content.group
      const cannedResponse = helpers.parseMulticastCannedResponse(
        payload.content
      )

      store.dispatch(function (state) {
        const cannedResponses = new Map(state.cannedResponses)
        const group = cannedResponses.get(groupId)

        if (group) {
          group.push(cannedResponse)
        }
        else {
          cannedResponses.set(groupId, [cannedResponse])
        }

        return {
          cannedResponses
        }
      })
    }

    if (payload.type === "lc2" && payload.content.name === "canned_response_update") {
      const groupId = payload.content.group
      const cannedResponse = helpers.parseMulticastCannedResponse(
        payload.content
      )

      store.dispatch(function (state) {
        const cannedResponses = new Map(state.cannedResponses)
        const group = (cannedResponses.get(groupId) || []).map(function (c) {
          return c.id === cannedResponse.id ? cannedResponse : c
        })

        cannedResponses.set(groupId, group)

        return {
          cannedResponses
        }
      })
    }

    if (payload.type === "lc2" && payload.content.name === "canned_response_remove") {
      const groupId = payload.content.group
      const id = payload.content.canned_response.id

      return store.dispatch(function (state) {
        const cannedResponses = new Map(state.cannedResponses)
        const group = (cannedResponses.get(groupId) || []).filter(function(c) {
          return c.id !== id
        })

        cannedResponses.set(groupId, group)

        return {
          cannedResponses
        }
      })
    }
  }

  function handleQueuePositionsUpdated(push: v35.agent.QueuePositionsUpdated) {
    const chatIds = push.payload.map(update => update.chat_id)
    const transitions = startChatTransitions(chatIds)

    store.dispatch(function (state) {
      const chats = new Map(state.chats)
      let chat: v35.agent.Chat | undefined
      let queuePosition: v35.agent.QueuePosition

      for (queuePosition of push.payload) {
        chat = chats.get(queuePosition.chat_id)

        if (!chat) {
          continue
        }

        chats.set(chat.id, helpers.updateThread(chat, queuePosition.thread_id, function (thread) {
          return {
            ...thread,
            queue: queuePosition.queue,
          }
        }))
      }

      return {
        chats
      }
    })

    transitions.commit()
  }

  function onChatRouteChange(t: ChatTransition) {
    const state = store.getState()
    const chatId = t.chatId
    const chatRoute = t.finalChatRoute
    const myChatIds = new Set(state.myChatIds)
    const supervisedChatIds = new Set(state.supervisedChatIds)
    const queuedChatIds = new Set(state.queuedChatIds)
    const unassignedChatIds = new Set(state.unassignedChatIds)
    const otherChatIds = new Set(state.otherChatIds)
    const archivedChatIds = new Set(state.archivedChatIds)
    const pinnedChatIds = new Set(state.pinnedChatIds)
    const inactiveChatIds = new Set(state.inactiveChatIds)

    myChatIds.delete(chatId)
    supervisedChatIds.delete(chatId)
    queuedChatIds.delete(chatId)
    unassignedChatIds.delete(chatId)
    otherChatIds.delete(chatId)
    archivedChatIds.delete(chatId)
    pinnedChatIds.delete(chatId)

    if (chatRoute === "my") {
      myChatIds.add(chatId)
    }
    else if (chatRoute === "supervised") {
      supervisedChatIds.add(chatId)
    }
    else if (chatRoute === "queued") {
      queuedChatIds.add(chatId)
    }
    else if (chatRoute === "unassigned") {
      unassignedChatIds.add(chatId)
    }
    else if (chatRoute === "other") {
      otherChatIds.add(chatId)
    }
    else if (chatRoute === "closed") {
      archivedChatIds.add(chatId)
      inactiveChatIds.add(chatId)
    }
    else if (chatRoute === "pinned") {
      pinnedChatIds.add(chatId)
      inactiveChatIds.add(chatId)
    }
    else {
      throw new RangeError("unknown chat route: " + chatRoute)
    }

    store.dispatch({
      myChatIds: Array.from(myChatIds),
      supervisedChatIds: Array.from(supervisedChatIds),
      queuedChatIds: Array.from(queuedChatIds),
      unassignedChatIds: Array.from(unassignedChatIds),
      otherChatIds: Array.from(otherChatIds),
      archivedChatIds: Array.from(archivedChatIds),
      pinnedChatIds: Array.from(pinnedChatIds),
      inactiveChatIds: Array.from(inactiveChatIds),
    })
  }

  function selectedChatFolder(selectedChatFolder: types.ChatFolder) {
    store.dispatch({
      selectedChatFolder
    })

    if (selectedChatFolder === "agents") {
      maybeSyncAgents().catch(function () {
        // The agent list renders the stored error and retry action.
      })
    }

    if (selectedChatFolder === "archived" || selectedChatFolder === "all") {
      maybeSyncArchivedChats()
    }
  }

  function getCurrentChatRoute(chatId: string) {
    const transition = chatRouter.transitions.get(chatId)

    if (transition) {
      return transition.initialChatRoute
    }

    return getChatRoute(chatId)
  }

  function startChatTransition(chatId: string) {
    const prevChatRoute = getChatRoute(chatId)
    let nextChatRoute: types.ChatRoute | undefined

    return { commit }

    function commit(requesterId: string | void) {
      nextChatRoute = getChatRoute(chatId)

      if (nextChatRoute) {
        chatRouter.setChatRoute(chatId, prevChatRoute, nextChatRoute, requesterId)
      }
    }
  }

  function startChatTransitions(chatIds: string[]) {
    const transitions = chatIds.map(startChatTransition)

    return {
      commit() {
        transitions.forEach(function (transition) {
          transition.commit()
        })
      }
    }
  }

  function getChatRoute(chatId: string) {
    const state = store.getState()
    const myProfileId = state.myProfile?.id
    const chat = state.chats.get(chatId)

    if (!myProfileId || !chat) {
      return
    }

    return helpers.getChatRoute(chat, myProfileId)
  }

  function sendTextMessage(chatId: string, text: string) {
    const state = store.getState()
    const chat = state.chats.get(chatId)
    const authorId = state.myProfile?.id
    let visibility: v35.agent.Visibility = "all"

    if (!chat) {
      throw new Error("Chat does not present in memory")
    }

    if (!authorId) {
      throw new Error("sendMessage: `authorId` can't be empty")
    }

    const thread = getActiveThread(chat)

    if (!thread) {
      throw new Error("chat should be activated")
    }

    if (store.getComposerMode(chatId, getCurrentChatRoute(chatId)) === "note") {
      visibility = "agents"
    }

    const customId = helpers.randomStr(8)
    const event: v35.agent.MessageEvent = {
      id: customId,
      custom_id: customId,
      author_id: authorId,
      type: "message",
      text: text,
      visibility: visibility,
      properties: {},
      created_at: new Date(),
      postback: null,
    }

    store.dispatch(function (state) {
      const chats = new Map(state.chats)
      const messageStatuses = new Map(state.messageStatuses)
      let chat = chats.get(chatId)

      if (chat) {
        chat = helpers.updateThread(chat, thread.id, function (thread) {
          return {
            ...thread,
            events: helpers.mergeEvents(thread.events, [event])
          }
        })

        chats.set(chat.id, chat)
      }

      messageStatuses.set(customId, "sending")

      return {
        chats,
        messageStatuses,
      }
    })

    getAccessToken()
      .then(function (accessToken) {
        return v35.agent.sendEvent(accessToken, {
          chat_id: chatId,
          event: event,
          attach_to_last_thread: false,
        })
      })
      .then(function (response) {
        store.dispatch(function (state) {
          const chats = new Map(state.chats)
          const messageStatuses = new Map(state.messageStatuses)
          let chat = chats.get(chatId)

          messageStatuses.delete(customId)

          if (chat) {
            chat = helpers.updateEventByCustomId(chat, thread.id, event.custom_id, function () {
              return {
                ...event,
                id: response.event_id,
              }
            })

            chats.set(chat.id, chat)
          }

          return {
            chats,
            messageStatuses
          }
        })
      })
      .catch(function (err) {
        store.dispatch(function (state) {
          return {
            messageStatuses: new Map(state.messageStatuses).set(customId, "failed")
          }
        })

        console.error(err)
      })
  }

  async function sendFileMessage(chatId: string, file: File) {
    const state = store.getState();
    const chat = state.chats.get(chatId)
    const authorId = state.myProfile?.id

    if (!chat) {
      throw new Error("Chat not found in store")
    }

    if (!authorId) {
      throw new Error("Can't determine message' author")
    }

    const thread = getActiveThread(chat)

    if (!thread) {
      throw new Error("chat should be activated")
    }

    let visibility: v35.agent.Visibility = "all"

    if (store.getComposerMode(chatId, getCurrentChatRoute(chatId)) === "note") {
      visibility = "agents"
    }

    const customId = helpers.randomStr(8)
    const url = URL.createObjectURL(file)

    const event: v35.agent.FileEvent = {
      id: customId,
      custom_id: customId,
      author_id: authorId,
      type: "file",
      visibility,
      url,
      name: file.name,
      content_type: file.type,
      size: file.size,
      thumbnail_url: url,
      thumbnail2x_url: url,
      width: 0,
      height: 0,
      created_at: new Date(),
      properties: {},
    }

    const progressSignal = new ProgressSignal()
    const abortController = new AbortController()

    store.dispatch(function (state) {
      const chats = new Map(state.chats)
      const filesUpload = new Map(state.filesUpload)
      const messageStatuses = new Map(state.messageStatuses)
      let chat = chats.get(chatId)

      if (chat) {
        chat = helpers.updateThread(chat, thread.id, function (thread) {
          return {
            ...thread,
            events: helpers.mergeEvents(thread.events, [event])
          }
        })

        chats.set(chat.id, chat)
      }

      filesUpload.set(customId, [progressSignal, abortController])
      messageStatuses.set(customId, "sending")

      return {
        chats,
        filesUpload,
        messageStatuses,
      }
    })

    try {
      const accessToken = await getAccessToken()
      const { url } = await v35.agent.uploadFile(accessToken, file, abortController.signal, progressSignal)
      const { event_id } = await v35.agent.sendEvent(accessToken, {
        chat_id: chatId,
        event: {
          visibility: "all",
          custom_id: customId,
          type: "file",
          url,
        },
        attach_to_last_thread: true,
      })

      store.dispatch(function (state) {
        const chats = new Map(state.chats)
        const filesUpload = new Map(state.filesUpload)
        const messageStatuses = new Map(state.messageStatuses)
        let chat = chats.get(chatId)

        filesUpload.delete(customId)
        messageStatuses.delete(customId)

        if (chat) {
          chat = helpers.updateEventByCustomId(chat, thread.id, customId, function () {
            return {
              ...event,
              id: event_id,
              url,
              thumbnail_url: url,
              thumbnail2x_url: url,
            }
          })

          chats.set(chat.id, chat)
        }

        return {
          chats,
          filesUpload,
          messageStatuses
        }
      })
    }
    catch (err) {
      store.dispatch(function (state) {
        const chats = new Map(state.chats)
        const filesUpload = new Map(state.filesUpload)
        const messageStatuses = new Map(state.messageStatuses)
        const chat = chats.get(chatId)

        filesUpload.delete(customId)

        if (err instanceof Error && err.name === "AbortError") {
          messageStatuses.delete(customId)

          if (chat) {
            chats.set(chat.id, helpers.deleteEventByCustomId(chat, thread.id, customId))
          }
        }
        else {
          messageStatuses.set(customId, "failed")
        }

        return {
          chats,
          filesUpload,
          messageStatuses
        }
      })
    }
    finally {
      URL.revokeObjectURL(url)
    }
  }

  function syncIncompleteThreadsAsync(chatId: string, signal?: AbortSignal) {
    const state = store.getState();
    const chat = state.chats.get(chatId)

    if (!chat) {
      return
    }

    const threadIds = getIncompleteThreadIds(chat)

    for (const threadId of threadIds) {
      const status = state.threadSyncStatuses.get(threadId)

      if (status === "fetching") {
        continue
      }

      store.dispatch(function (state) {
        return {
          threadSyncStatuses: new Map(state.threadSyncStatuses).set(threadId, "fetching")
        }
      })

      getAccessToken()
        .then(function (accessToken) {
          return v35.agent.getChat(accessToken, { chat_id: chatId, thread_id: threadId })
        })
        .then(function (chat) {
          store.setIncomingChat(chat)
        })
        .catch(function (err) {
          console.warn("fail to fetch thread", err)
        })
        .finally(function () {
          store.dispatch(function (state) {
            return {
              threadSyncStatuses: new Map(state.threadSyncStatuses).set(threadId, "idle")
            }
          })
        })
    }
  }

  async function maybeSyncChatGap(chatId: string, gap: types.ChatGap, options?: {
    onLoad?(): void
  }) {
    const state = store.getState()

    if (state.chatGapStatuses.get(gap.id) === "fetching") {
      return
    }

    store.dispatch({
      chatGapStatuses: new Map(state.chatGapStatuses).set(gap.id, "fetching")
    })

    const from = gap.filters_from ? helpers.toISOString(new Date(gap.filters_from)) : undefined
    const to = gap.filters_to ? helpers.toISOString(new Date(gap.filters_to)) : undefined

    getAccessToken()
      .then(function (accessToken) {
        return v35.agent.listThreads(accessToken, {
          chat_id: chatId,
          sort_order: gap.sort_order,
          limit: gap.limit,
          filters: { from, to }
        })
      })
      .then(function (resp) {
        if (typeof options?.onLoad === "function") {
          options.onLoad()
        }

        store.setChatThreads(chatId, resp.threads)
      })
      .catch(function (err) {
        console.error(err)
      })
      .finally(function () {
        store.dispatch({
          chatGapStatuses: new Map(state.chatGapStatuses).set(gap.id, "idle")
        })
      })
  }

  function maybeMarkEventsAsSeen(chatId: string, event: v35.agent.Event) {
    const state = store.getState();
    const chat = state.chats.get(chatId)
    const myProfile = state.myProfile

    if (!chat || !myProfile) {
      return
    }

    const user = chatUserFinder.findUser(chat, myProfile.id)

    if (!user) {
      return
    }

    if (event.created_at.getTime() <= user.events_seen_up_to.getTime()) {
      return
    }

    store.dispatch(function (state) {
      const chats = new Map(state.chats)
      const chat = chats.get(chatId)

      if (!chat) {
        return
      }

      chats.set(chatId, helpers.updateUser(chat, user.id, function (user) {
        return {
          ...user,
          events_seen_up_to: event.created_at
        }
      }))

      return { chats }
    })

    getAccessToken()
      .then(function (accessToken) {
        return v35.agent.markEventsAsSeen(accessToken, {
          chat_id: chatId,
          seen_up_to: helpers.toISOString(event.created_at)
        })
      })
      .catch(function (err) {
        console.error("fail to mark events as seen", err)
      })
  }

  function toggleDetailsSection() {
    store.dispatch(function (state) {
      return {
        showDetailsSection: !state.showDetailsSection
      }
    })
  }

  function toggleRoutingStatus() {
    const state = store.getState()
    const myProfileId = state.myProfile?.id

    if (!myProfileId) {
      throw new ErrorWithType("`agent_id` can't be determined", "validation", 400)
    }

    if (state.isUpdatingRoutingStatus) {
      throw new ErrorWithType("Pending routing update", "validation", 400)
    }

    const currentStatus = state.routingStatuses.get(myProfileId)
    const nextStatus = currentStatus === "accepting_chats" ? "not_accepting_chats" : "accepting_chats"

    store.dispatch(function (state) {
      return {
        routingStatuses: new Map(state.routingStatuses).set(myProfileId, nextStatus),
        isUpdatingRoutingStatus: true,
      }
    })

    getAccessToken()
      .then(function (accessToken) {
        return v35.agent.setRoutingStatus(accessToken, {
          status: nextStatus,
          agent_id: myProfileId
        })
      })
      .catch(function (err) {
        console.warn("fail to update routing status", err)

        if (currentStatus) {
          store.dispatch(function (state) {
            return {
              routingStatuses: new Map(state.routingStatuses).set(myProfileId, currentStatus),
            }
          })
        }
      })
      .finally(function () {
        store.dispatch({
          isUpdatingRoutingStatus: false
        })
      })
  }

  function setRoutingStatus(status: v35.agent.RoutingStatus) {
    const state = store.getState()
    const agent_id = state.myProfile?.id

    if (!agent_id) {
      throw new ErrorWithType("`agent_id` can't be determined", "validation", 400)
    }

    store.dispatch(function (state) {
      return {
        routingStatuses: new Map(state.routingStatuses).set(agent_id, status),
      }
    })

    getAccessToken()
      .then(function (accessToken) {
        return v35.agent.setRoutingStatus(accessToken, { status, agent_id })
      })
      .catch(function (err) {
        console.error(err)
      })
  }

  function startChat(chatId: string) {
    const chatRoute = getCurrentChatRoute(chatId)
    const myProfileId = store.getState().myProfile?.id

    if (!myProfileId) {
      throw new Error(`myProfileId can't be empty.`)
    }

    if (chatRoute === "queued") {
      return getAccessToken()
        .then(function (accessToken) {
          return v35.agent.addUserToChat(accessToken, {
            chat_id: chatId,
            user_id: myProfileId,
            user_type: "agent",
            visibility: "all"
          })
        })
    }
  }

  function selectAgent(agentId: string) {
    store.dispatch({
      selectedAgentId: agentId,
      selectedChatId: null
    })
  }

  function selectChat(chatId: string) {
    const state = store.getState();
    const chat = state.chats.get(chatId)
    let groupId = 0

    if (chat && chat.access.group_ids.length > 0) {
      groupId = chat.access.group_ids[0]
    }

    store.dispatch({
      selectedChatId: chatId,
      selectedAgentId: null
    })

    const promises = [
      syncIncompleteThreadsAsync(chatId),
      maybeSyncCannedResponses(0),
      maybeSyncCannedResponses(groupId),
    ]

    return Promise.all(promises).catch(function (err) {
      console.warn(err)
    })
  }

  async function assignChatToMe(chatId: string) {
    const accessToken = await getAccessToken()
    const state = store.getState()
    const myProfile = state.myProfile

    if (!myProfile) {
      return
    }


    return v35.agent.addUserToChat(accessToken, {
      chat_id: chatId,
      user_id: myProfile.id,
      user_type: "agent",
      visibility: "all",
      ignore_requester_presence: true
    })
      .catch(function (err) {
        if (err instanceof ErrorWithType && err.type === "chat_inactive") {
          let groupId = 0
          const state = store.getState();
          const chat = state.chats.get(chatId)

          if (chat?.access.group_ids && chat.access.group_ids.length > 0) {
            groupId = chat.access.group_ids[0]
          }

          return v35.agent.resumeChat(accessToken, {
            chat: {
              id: chatId,
              access: {
                group_ids: [groupId]
              },
              users: [{
                id: myProfile.id,
                type: "agent",
              }]
            }
          })
        }

        throw err
      })
      .catch(console.error)
  }

  async function unpinChat(chatId: string) {
    const accessToken = await getAccessToken()

    v35.agent.updateChatProperties(accessToken, {
      id: chatId,
      properties: {
        routing: {
          pinned: false
        }
      }
    })
      .catch(console.error)
  }

  async function pickChatFromQueue(chatId: string) {
    const accessToken = await getAccessToken()
    const myProfileId = store.getState().myProfile?.id

    if (!myProfileId) {
      return
    }

    v35.agent.addUserToChat(accessToken, {
      chat_id: chatId,
      user_id: myProfileId,
      user_type: "agent",
      visibility: "all",
      ignore_requester_presence: true
    }).catch(console.error)
  }

  async function startSuperviseChat(chatId: string) {
    const accessToken = await getAccessToken()
    const myProfileId = store.getState().myProfile?.id
    const state = store.getState();
    const chat = state.chats.get(chatId)

    if (!myProfileId || !chat) {
      return
    }

    return Promise.all([
      v35.agent.followChat(accessToken, {
        id: chatId
      }),
      v35.agent.addUserToChat(accessToken, {
        chat_id: chatId,
        user_id: myProfileId,
        visibility: "agents",
        user_type: "agent",
        ignore_requester_presence: true,
      })
    ]).catch(console.error)
  }

  async function takeOverChat(chatId: string) {
    const accessToken = await getAccessToken()
    const myProfileId = store.getState().myProfile?.id

    if (!myProfileId) {
      return
    }

    v35.agent.transferChat(accessToken, {
      id: chatId,
      target: {
        type: "agent",
        ids: [myProfileId]
      },
      ignore_agents_availability: true,
      ignore_requester_presence: true,
    }).catch(console.error)
  }

  async function deactivateChat(chatId: string) {
    const accessToken = await getAccessToken()

    v35.agent.deactivateChat(accessToken, { id: chatId }).catch(function (err) {
      console.error(err.message)
    })
  }

  async function transferChat(chatId: string, target: { type: "group" | "agent", ids: Array<string | number> }) {
    const accessToken = await getAccessToken()
    const state = store.getState()

    if (state.selectedChatId === chatId) {
      store.dispatch({ selectedChatId: "" })
    }

    v35.agent.transferChat(accessToken, {
      id: chatId,
      target: target,
      ignore_agents_availability: true,
      ignore_requester_presence: true,
    }).catch(function (err) {
      alert(err.message)
    })
  }

  async function maybeSyncPinnedChats() {
    const state = store.getState()
    const status = state.pinnedChatsStatus
    const accessToken = await getAccessToken()

    if (status !== "unknown") {
      return
    }

    store.dispatch({ pinnedChatsStatus: "fetching" })

    return v35.agent.listChats(accessToken, {
      filters: {
        include_active: false,
        include_chats_without_threads: false,
        properties: {
          routing: {
            pinned: {
              values: [true]
            }
          }
        },
      },
      limit: 25,
    })
      .then(function (resp) {
        store.dispatch(function (state) {
          const pinnedChatIds = resp.chats.map(c => c.id)
          const chats = mergeChats(state.chats, helpers.mapBy(resp.chats, "id"))
          return {
            chats,
            pinnedChatIds,
            pinnedChatsStatus: "up",
            pinnedChatsNextPageId: resp.next_page_id
          }
        })
      })
      .catch(function (err) {
        store.dispatch({
          pinnedChatsStatus: "fail",
          pinnedChatsSyncError: String(err.message)
        })
      })
  }

  async function maybeLoadMorePinnedChats() {
    const accessToken = await getAccessToken()
    const state = store.getState()

    if (state.pinnedChatsStatus !== "up") {
      return
    }

    if (!state.pinnedChatsNextPageId) {
      return
    }

    store.dispatch({
      pinnedChatsStatus: "fetching-more"
    })

    return v35.agent.listChats(accessToken, {
      page_id: state.pinnedChatsNextPageId
    })
      .then(function (resp) {
        store.dispatch(function (state) {
          const incomingChatIds = resp.chats.map(c => c.id)
          const archivedChatIds = helpers.unique(state.archivedChatIds, incomingChatIds)
          const chats = mergeChats(state.chats, helpers.mapBy(resp.chats, "id"))

          return {
            chats,
            archivedChatIds,
            archivedChatsStatus: "up",
            archivedChatsNextPageId: resp.next_page_id,
          }
        })
      })
      .catch(function (err) {
        store.dispatch({
          pinnedChatsStatus: "fail",
          pinnedChatsSyncError: String(err.message)
        })
      })
  }

  async function maybeSyncArchivedChats() {
    const accessToken = await getAccessToken()
    const state = store.getState()

    if (state.archivedChatsStatus !== "unknown") {
      return
    }

    store.dispatch({
      archivedChatsStatus: "fetching"
    })

    return v35.agent.listChats(accessToken, {
      filters: {
        include_active: false,
        include_chats_without_threads: false,
        properties: {
          routing: {
            pinned: {
              values: [false]
            }
          }
        },
      },
      limit: 25,
    })
      .then(function (resp) {
        store.dispatch(function (state) {
          return {
            chats: mergeChats(state.chats, helpers.mapBy(resp.chats, "id")),
            archivedChatIds: resp.chats.map(c => c.id),
            archivedChatsStatus: "up",
            archivedChatsNextPageId: resp.next_page_id
          }
        })
      })
      .catch(function (err) {
        console.error(err)
        store.dispatch({
          archivedChatsStatus: "fail",
          archivedChatsSyncError: String(err.message)
        })
      })
  }

  async function maybeLoadMoreArchivedChats() {
    const accessToken = await getAccessToken()
    const state = store.getState()

    if (state.archivedChatsStatus !== "up") {
      return
    }

    const page_id = state.archivedChatsNextPageId

    if (!page_id) {
      return
    }

    store.dispatch({
      archivedChatsStatus: "fetching-more"
    })

    return v35.agent.listChats(accessToken, { page_id })
      .then(function (resp) {
        store.dispatch(function (state) {
          const incomingChatIds = resp.chats.map(c => c.id)
          const archivedChatIds = helpers.unique(state.archivedChatIds, incomingChatIds)
          const chats = mergeChats(state.chats, helpers.mapBy(resp.chats, "id"))

          return {
            chats,
            archivedChatIds,
            archivedChatsStatus: "up",
            archivedChatsNextPageId: resp.next_page_id
          }
        })
      })
      .catch(function (err) {
        console.error(err)
        store.dispatch({
          archivedChatsStatus: "fail",
          archivedChatsSyncError: String(err.message),
        })
      })
  }

  async function maybeSyncInactiveChats() {
    const accessToken = await getAccessToken()
    const state = store.getState()

    if (state.inactiveChatsStatus !== "unknown") {
      return
    }

    store.dispatch({
      inactiveChatsStatus: "fetching"
    })

    return v35.agent.listChats(accessToken, {
      filters: {
        include_active: false,
        include_chats_without_threads: false,
      },
      limit: 50,
    })
      .then(function (resp) {
        store.dispatch(function (state) {
          const inactiveChatIds = resp.chats.map(c => c.id)
          const chats = mergeChats(state.chats, helpers.mapBy(resp.chats, "id"))

          return {
            chats,
            inactiveChatIds,
            inactiveChatsStatus: "up",
            inactiveChatsNextPageId: resp.next_page_id,
          }
        })
      })
      .catch(function (err) {
        store.dispatch({
          inactiveChatsStatus: "fail",
          inactiveChatsSyncError: String(err.message)
        })
      })
  }

  async function maybeLoadMoreInactiveChats() {
    const accessToken = await getAccessToken()
    const state = store.getState()

    if (state.inactiveChatsStatus !== "up") {
      return
    }

    const page_id = state.inactiveChatsNextPageId

    if (!page_id) {
      return
    }

    store.dispatch({
      inactiveChatsStatus: "fetching-more"
    })

    return v35.agent.listChats(accessToken, {
      page_id
    })
      .then(function (resp) {
        store.dispatch(function (state) {
          const incomingChatIds = resp.chats.map(c => c.id)
          const inactiveChatIds = helpers.unique(state.inactiveChatIds, incomingChatIds)
          const chats = mergeChats(state.chats, helpers.mapBy(resp.chats, "id"))

          return {
            chats,
            inactiveChatIds,
            inactiveChatsStatus: "up",
            inactiveChatsNextPageId: resp.next_page_id
          }
        })
      })
      .catch(function (err) {
        store.dispatch({
          inactiveChatsStatus: "fail",
          inactiveChatsSyncError: String(err.message)
        })
      })
  }

  function maybeSyncCannedResponses(groupId: number, signal?: AbortSignal) {
    const state = store.getState()

    if (state.cannedResponses.has(groupId) || state.cannedResponsesAuthorizationRequired) {
      return
    }

    const pending = cannedResponsesSyncs.get(groupId)

    if (pending) {
      return pending
    }

    const sync = syncCannedResponses(groupId, signal).catch(function (err) {
      if (helpers.isCannedResponsesScopeError(err)) {
        return store.dispatch({
          cannedResponsesAuthorizationRequired: true,
          cannedResponsesNoticeDismissed: false,
        })
      }

      throw err
    }).finally(function () {
      cannedResponsesSyncs.delete(groupId)
    })

    cannedResponsesSyncs.set(groupId, sync)

    return sync
  }

  async function syncCannedResponses(groupId: number, signal?: AbortSignal) {
    const accessToken = await getAccessToken()
    const cannedResponses: v36.conf.CannedResponse[] = []
    let pageId: string | undefined

    do {
      signal?.throwIfAborted()

      if (store.getState().cannedResponsesAuthorizationRequired) {
        return
      }

      const page = await v36.conf.listCannedResponses(accessToken, {
        group_ids: [groupId],
        include_private: true,
        limit: 100,
        page_id: pageId,
      }, signal)

      cannedResponses.push(...page.canned_responses)

      pageId = page.next_page_id
    } while (pageId)

    signal?.throwIfAborted()

    if (store.getState().cannedResponsesAuthorizationRequired) {
      return
    }

    store.dispatch(function (state) {
      const nextCannedResponse = new Map(state.cannedResponses)

      nextCannedResponse.set(groupId, cannedResponses)

      return {
        cannedResponses: nextCannedResponse
      }
    })
  }

  async function syncRoutingStatuses() {
    const accessToken = await getAccessToken()

    return v35.agent.listRoutingStatuses(accessToken).then(function (routingStatuses) {
      store.dispatch({ routingStatuses })
    })
  }

  async function maybeSyncAgents() {
    const state = store.getState()

    if (state.agentsStatus === "loaded") {
      return
    }

    if (state.agentsStatus === "loading") {
      return
    }

    return syncAgents()
  }

  async function syncAgents() {
    store.dispatch({
      agentsStatus: "loading",
      agentsError: ""
    })

    try {
      const accessToken = await getAccessToken()
      const signal = AbortSignal.timeout(30_000)
      const agents = await v35.conf.listAgents(accessToken, {
        fields: ["job_title"]
      }, signal)

      store.dispatch({
        agents,
        agentsStatus: "loaded"
      })
    }
    catch (error) {
      console.log(error)
      store.dispatch({
        agentsStatus: "error",
        agentsError: error instanceof Error ? error.message : String(error)
      })
      throw error
    }
  }

  async function syncGroups() {
    const accessToken = await getAccessToken()
    const signal = AbortSignal.timeout(30_000)
    const groups = await v35.conf.listGroups(accessToken, {
      fields: ["routing_status"]
    }, signal)

    store.dispatch({ groups })
  }

  async function maybeSyncGroups() {
    const { groups } = store.getState()

    if (groups.length > 1) {
      return
    }

    return syncGroups()
  }

  async function search(query: string) {
    const accessToken = await getAccessToken()
    const highlightTag = `x_highlight`

    query = query.trim()

    if (searchAbortController) {
      searchAbortController.abort()
    }

    searchAbortController = new AbortController()

    if (query.length === 0) {
      return store.dispatch({
        searchMode: "focus",
        searchQuery: "",
        searchResults: [],
      })
    }

    store.dispatch(function (state) {
      return {
        searchQuery: query,
        searchMode: "searching",
        searchRecentQueries: helpers.unique([query], state.searchRecentQueries)
      }
    })

    v35.agent.listArchives(accessToken, {
      filters: {
        query
      },
      highlights: {
        pre_tag: `<${highlightTag}>`,
        post_tag: `</${highlightTag}>`,
      },
      limit: 25
    }, searchAbortController.signal)
      .then(function (response) {
        store.dispatch(function (state) {
          let chats = state.chats

          for (const chat of response.chats) {
            chats = mergeChats(chats, new Map([[chat.id, chat]]))
          }

          return {
            chats: chats,
            searchMode: "results",
            searchQuery: query,
            searchResults: helpers.getSearchResults(response.chats, highlightTag),
            searchRecentQueries: helpers.unique([query], state.searchRecentQueries),
            searchFoundChats: response.found_chats,
            searchNextPageId: response.next_page_id,
          }
        })

      })
      .catch(function (err) {
        console.error(err)
        store.dispatch({
          searchMode: "error",
          searchErrorMessage: err.message
        })
      })
  }

  function cancelSearch() {
    if (searchAbortController) {
      searchAbortController.abort()
    }
  }

  function updateAndFocusChatSearchInput(query: string) {
    if (chatSearchInputRef.current) {
      chatSearchInputRef.current.value = query
      chatSearchInputRef.current.focus()
      chatSearchInputRef.current.setSelectionRange(0, query.length)
    }
  }

  function selectSearchResult(result: types.SearchResult) {
    store.dispatch({
      selectedChatId: result.chatId,
      selectedAgentId: null,
      searchSelectedResult: result.id,
    })

    if (visibleChatViewRef.current) {
      if (result.threadId && result.eventId) {
        visibleChatViewRef.current.highlightEvent(result.eventId)
      }
    }
  }

  function deleteRecentSearchQuery(query: string) {
    store.dispatch(function (state) {
      const searchRecentQueries = state.searchRecentQueries.filter(function (v) {
        return v !== query
      })

      return {
        searchRecentQueries
      }
    })
  }

  async function maybeParseUserAgent(userAgent: string) {
    const state = store.getState()
    const parsedUserAgents = state.parsedUserAgents[userAgent]

    if (parsedUserAgents) {
      return
    }

    set({
      status: "pending"
    })

    api.parseUserAgent({ user_agent: userAgent })
      .then(function (parsedUserAgent) {
        set({
          status: "done",
          userAgent: parsedUserAgent
        })
      })
      .catch(function (err) {
        set({
          status: "failed",
          errorMessage: err.message
        })
      })

    function set(parsedUserAgent: types.ParsedUserAgent) {
      store.dispatch(function (state) {
        return {
          parsedUserAgents: Object.assign({}, state.parsedUserAgents, {
            [userAgent]: parsedUserAgent
          })
        }
      })
    }
  }

  async function getAccessToken(): Promise<string> {
    const threshold = 5 * 60 * 1000
    const state = store.getState()

    if (!state.credentials) {
      throw new Error("no access token")
    }

    let credentials = state.credentials

    if (credentials.expired_at.getTime() > (Date.now() + threshold)) {
      return credentials.access_token
    }

    const lock = await createLock("refresh_token", 10 * 1000)

    try {
      const nextState = helpers.getStateFromLocalStore()

      if (nextState.credentials && nextState.credentials.expired_at.getTime() > (Date.now() + threshold)) {
        store.dispatch(nextState)

        return nextState.credentials.access_token
      }

      credentials = await api.token({
        grant_type: "refresh_token",
        refresh_token: credentials.refresh_token
      })

      store.dispatch({ credentials })

      return credentials.access_token
    }
    finally {
      lock.release()
    }
  }

  async function onPaste(event: ClipboardEvent) {
    const state = store.getState()

    if (!state.selectedChatId) {
      return
    }

    if (state.mediaPreview) {
      return
    }

    if (!event.clipboardData?.files) {
      return
    }

    if (event.clipboardData.files.length === 0) {
      return
    }

    event.preventDefault()

    const files = Array.from(event.clipboardData.files)

    if (files.length === 0) {
      return
    }

    store.dispatch({
      openModal: {
        type: "file-upload-modal",
        chatId: state.selectedChatId,
        files
      }
    })
  }

  function authorize() {
    return window.location.replace(accounts.getAccountsUrl({
      response_type: "code",
      client_id: options.clientId,
      redirect_uri: options.redirectUrl,
    }))
  }

  async function restoreSelectedChat() {
    const chatId = store.getState().selectedChatId

    if (!chatId) {
      return
    }

    if (!store.getState().chats.has(chatId)) {
      const token = await getAccessToken()
      const chat = await v35.agent.getChat(token, { chat_id: chatId })
      const transition = startChatTransition(chatId)

      store.setIncomingChat(chat)
      transition.commit()
    }

    if (store.getState().selectedChatId === chatId) {
      await selectChat(chatId)
    }
  }
}

function getTimezone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone
}
