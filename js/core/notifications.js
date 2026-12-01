const Notifications = {
  items: [],

  getAll() {
    return [...this.items]
  },

  save(notifications) {
    this.items = notifications
    document.dispatchEvent(new CustomEvent("ihelpy:notifications-changed"))
  },

  create({ recipientEmail = "", title, message, ticketId = "", type = "info" }) {
    const notification = {
      id: `notification-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      recipientEmail: String(recipientEmail).toLowerCase(),
      title: title || "Atualização no iHelpy",
      message: message || "",
      ticketId,
      type,
      read: false,
      createdAt: new Date().toISOString()
    }
    this.save([notification, ...this.getAll()].slice(0, 200))
    return notification
  },

  forUser(email) {
    const normalizedEmail = String(email || "").toLowerCase()
    return this.getAll().filter(notification => !notification.recipientEmail || notification.recipientEmail === normalizedEmail)
  },

  unreadCount(email) {
    return this.forUser(email).filter(notification => !notification.read).length
  },

  markRead(id, email) {
    const normalizedEmail = String(email || "").toLowerCase()
    this.save(this.getAll().map(notification => {
      if (notification.id === id && (!notification.recipientEmail || notification.recipientEmail === normalizedEmail)) {
        return { ...notification, read: true }
      }
      return notification
    }))
  },

  markAllRead(email) {
    const normalizedEmail = String(email || "").toLowerCase()
    this.save(this.getAll().map(notification => {
      if (!notification.recipientEmail || notification.recipientEmail === normalizedEmail) return { ...notification, read: true }
      return notification
    }))
  },

  bindBell() {
    const button = document.getElementById("notificationsBtn")
    const user = typeof Auth !== "undefined" ? Auth.getCurrentUser() : null
    if (!button || !user || button.dataset.notificationsBound === "true") return
    button.dataset.notificationsBound = "true"
    const panel = document.createElement("section")
    panel.id = "notificationsPanel"
    panel.className = "notifications-panel"
    panel.setAttribute("role", "region")
    panel.setAttribute("aria-label", "Notificações")
    panel.hidden = true
    panel.innerHTML = `
      <div class="notifications-panel-header">
        <h2>Notificações</h2>
        <button class="notifications-mark-all" type="button">Marcar todas como lidas</button>
      </div>
      <div class="notifications-list" aria-live="polite"></div>
    `
    document.body.appendChild(panel)
    const list = panel.querySelector(".notifications-list")
    const markAllButton = panel.querySelector(".notifications-mark-all")

    button.setAttribute("aria-controls", panel.id)
    button.setAttribute("aria-haspopup", "true")
    button.setAttribute("aria-expanded", "false")

    const setOpen = isOpen => {
      panel.hidden = !isOpen
      button.setAttribute("aria-expanded", String(isOpen))
    }

    const update = () => {
      const unread = this.unreadCount(user.email)
      const dot = button.querySelector(".notification-dot")
      button.setAttribute("aria-label", unread ? `Notificações: ${unread} não lida${unread === 1 ? "" : "s"}` : "Notificações")
      if (dot) {
        dot.textContent = unread ? String(Math.min(unread, 99)) + (unread > 99 ? "+" : "") : ""
        dot.hidden = unread === 0
      }
    }

    const render = () => {
      const unread = this.forUser(user.email).filter(notification => !notification.read)
      list.textContent = ""
      markAllButton.hidden = unread.length === 0

      if (!unread.length) {
        const emptyMessage = document.createElement("p")
        emptyMessage.className = "notifications-empty"
        emptyMessage.textContent = "Tudo lido. Você não tem notificações pendentes."
        list.appendChild(emptyMessage)
        update()
        return
      }

      unread.forEach(notification => {
        const item = document.createElement("article")
        item.className = "notification-item"
        const type = ["success", "warning", "error"].includes(notification.type) ? notification.type : "info"
        item.classList.add(`notification-item--${type}`)

        const content = document.createElement("div")
        content.className = "notification-item-content"

        const title = document.createElement("h3")
        title.textContent = notification.title || "Atualização no iHelpy"

        const message = document.createElement("p")
        message.textContent = notification.message || ""

        const createdAt = new Date(notification.createdAt)
        if (!Number.isNaN(createdAt.getTime())) {
          const time = document.createElement("time")
          time.dateTime = createdAt.toISOString()
          time.textContent = createdAt.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
          content.appendChild(time)
        }

        const markReadButton = document.createElement("button")
        markReadButton.className = "notification-mark-read"
        markReadButton.type = "button"
        markReadButton.textContent = "Marcar como lida"
        markReadButton.setAttribute("aria-label", `Marcar como lida: ${title.textContent}`)
        markReadButton.addEventListener("click", () => this.markRead(notification.id, user.email))

        content.prepend(title, message)
        item.append(content, markReadButton)
        list.appendChild(item)
      })

      update()
    }

    button.addEventListener("click", () => {
      if (typeof Navigation !== "undefined") Navigation.ringBell()
      const isOpen = panel.hidden
      setOpen(isOpen)
      if (isOpen) render()
    })

    markAllButton.addEventListener("click", () => this.markAllRead(user.email))
    document.addEventListener("ihelpy:notifications-changed", render)
    document.addEventListener("click", event => {
      if (!panel.hidden && !panel.contains(event.target) && !button.contains(event.target)) setOpen(false)
    })
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && !panel.hidden) {
        setOpen(false)
        button.focus()
      }
    })
    render()
  }
}
