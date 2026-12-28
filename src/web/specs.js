const specsView = (() => {
    const section = document.getElementById('specPanel')
    const status = document.getElementById('specStatus')
    const content = document.getElementById('specContent')
    const refresh = document.getElementById('specRefresh')
    const gib = 1024 ** 3
    const number = value => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value)
    const positive = value => Number.isFinite(value) && value > 0
    const memory = bytes => positive(bytes) ? number(bytes / gib) + ' GiB' : null
    const capacity = bytes => positive(bytes)
        ? number(bytes / (bytes >= 1e12 ? 1e12 : 1e9)) + (bytes >= 1e12 ? ' TB' : ' GB')
        : null
    const energy = value => positive(value) ? number(value / 1000) + ' Wh' : null
    const withUnit = (value, unit) => positive(value) ? number(value) + ' ' + unit : null
    let collectedAt = 0, pending = false

    function element(tag, text, className) {
        const node = document.createElement(tag)
        if (text) node.textContent = text
        if (className) node.className = className
        return node
    }

    function card(title, description) {
        const article = element('article', null, 'specCard')
        article.append(element('h2', title), element('p', description, 'specDescription'))
        return article
    }

    function rows(parent, fields) {
        const list = element('dl', null, 'specRows')
        for (const [label, value] of fields) {
            const row = element('div')
            row.append(element('dt', label), element('dd', value || 'Unavailable'))
            list.append(row)
        }
        parent.append(list)
    }

    function items(parent, data, render) {
        if (!data.length) parent.append(element('p', 'Not reported by Windows.', 'specEmpty'))
        else data.forEach((item, index) => {
            const group = element('div', null, 'specItem')
            render(group, item, index)
            parent.append(group)
        })
    }

    function memoryConfiguration(devices) {
        const groups = new Map()
        for (const device of devices) {
            const label = [memory(device.capacity), device.type, withUnit(device.speed, 'MT/s')]
                .filter(Boolean).join(' · ')
            if (label) groups.set(label, (groups.get(label) || 0) + 1)
        }
        return [...groups].map(([label, count]) => count + ' × ' + label).join(' / ')
    }

    function render(data) {
        const system = data.system || {}
        const fragment = document.createDocumentFragment()
        const identity = element('article', null, 'specIdentity')
        identity.append(
            element('small', system.manufacturer || 'Monitored computer', 'specEyebrow'),
            element('h2', system.model || 'Computer model unavailable'),
            element('p', [system.os, system.architecture, system.build && 'Build ' + system.build].filter(Boolean).join(' · '))
        )
        fragment.append(identity)
        const grid = element('div', null, 'specGrid')
        let panel = card('Processor', 'Executes applications and general-purpose calculations.')
        items(panel, data.processors, (group, cpu) => {
            group.append(element('h3', cpu.name || 'Processor'))
            rows(group, [
                ['Physical cores', cpu.cores && number(cpu.cores)],
                ['Logical threads', cpu.threads && number(cpu.threads)],
                ['Reported clock', withUnit(cpu.clockMHz, 'MHz')],
                ['L3 cache', withUnit(cpu.l3KiB && cpu.l3KiB / 1024, 'MiB')],
                ['Socket', cpu.socket]
            ])
            if (positive(cpu.clockMHz)) group.append(element('p', 'The reported clock is a Windows specification. Live and boost clocks can differ.', 'specNote'))
        })
        grid.append(panel)

        panel = card('Graphics', 'Handles rendering, games, video and supported GPU-accelerated tasks.')
        items(panel, data.graphics, (group, gpu) => {
            group.append(element('h3', gpu.name || 'Graphics adapter'))
            rows(group, [
                ['Adapter type', gpu.kind],
                [gpu.kind === 'Integrated' ? 'Reported reserved memory' : 'Reported graphics memory', memory(gpu.reportedMemory)],
                ['Driver version', gpu.driver]
            ])
            if (gpu.kind === 'Integrated') group.append(element('p', 'Integrated graphics can also share system memory.', 'specNote'))
        })
        grid.append(panel)

        panel = card('Memory', 'Keeps active programs and working data readily available.')
        rows(panel, [
            ['Installed RAM', memory(data.memory.installed)],
            ['Usable by Windows', memory(data.memory.usable)],
            ['Reported configuration', memoryConfiguration(data.memory.devices)],
            ['Part number', [...new Set(data.memory.devices.map(device => device.part).filter(Boolean))].join(', ')]
        ])
        if (data.upgrades.verified) panel.append(element('p', 'Memory type and physical upgrade options are confirmed in the manufacturer guidance below.', 'specNote'))
        grid.append(panel)

        panel = card('Storage', 'Stores files, games, applications and the operating system.')
        items(panel, data.storage, (group, drive) => {
            group.append(element('h3', drive.name || 'Storage device'))
            rows(group, [
                ['Capacity', capacity(drive.capacity)],
                ['Media', drive.media === 'Unspecified' ? null : drive.media],
                ['Connection', drive.bus]
            ])
        })
        grid.append(panel)

        panel = card('Display', 'Shows the preferred modes reported by connected monitors.')
        items(panel, data.displays, (group, display, index) => {
            group.append(element('h3', display.name || (display.manufacturer ? display.manufacturer + ' display' : 'Display ' + (index + 1))))
            rows(group, [
                ['Preferred resolution', display.width && display.height ? display.width + ' × ' + display.height : null],
                ['Preferred refresh rate', withUnit(display.refreshHz, 'Hz')],
                ['Approximate diagonal', positive(display.diagonal) ? number(display.diagonal) + ' in' : null]
            ])
        })
        grid.append(panel)

        panel = card('Battery', 'Compares the reported charge capacity with the original design capacity.')
        if (!data.batteries.length) panel.append(element('p', 'No battery information reported by Windows.', 'specEmpty'))
        else items(panel, data.batteries, (group, battery) => {
            group.append(element('h3', battery.name || 'Battery'))
            const health = positive(battery.designMWh) && positive(battery.fullMWh)
                ? battery.fullMWh / battery.designMWh * 100 : null
            rows(group, [
                ['Design capacity', energy(battery.designMWh)],
                ['Full charge capacity', energy(battery.fullMWh)],
                ['Estimated health', withUnit(health, '%')]
            ])
            if (health !== null && health < 70) group.append(element('p',
                'The reported capacity is substantially below the original rating. Expect shorter unplugged runtime under comparable loads.', 'specNote'))
        })
        grid.append(panel)

        panel = card('System & firmware', 'Identifies the mainboard and system software.')
        rows(panel, [
            ['Motherboard', system.board],
            ['BIOS version', system.bios],
            ['BIOS release date', system.biosDate],
            ['Operating system', system.os],
            ['Windows build', system.build],
            ['Architecture', system.architecture]
        ])
        grid.append(panel)
        fragment.append(grid)

        const insights = element('div', null, 'specInsights')
        panel = card('What this PC can handle', 'A practical assessment based on the detected components. Use Tests for measured performance.')
        for (const capability of data.capabilities) {
            const group = element('div', null, 'specItem')
            group.append(element('h3', capability.title), element('p', capability.detail))
            panel.append(group)
        }
        insights.append(panel)

        panel = card('Upgrade options', data.upgrades.verified
            ? 'Manufacturer documentation matched to the detected model.'
            : 'Hardware-specific compatibility has not been verified.')
        for (const [title, detail] of [['Memory', data.upgrades.memory], ['Storage', data.upgrades.storage]]) {
            const group = element('div', null, 'specItem')
            group.append(element('h3', title), element('p', detail))
            panel.append(group)
        }
        if (data.upgrades.source) {
            const link = element('a', data.upgrades.source.label, 'specSource')
            link.href = data.upgrades.source.url
            link.target = '_blank'
            link.rel = 'noopener noreferrer'
            panel.append(link)
        }
        insights.append(panel)
        fragment.append(insights)
        content.replaceChildren(fragment)
    }

    async function load(force = false) {
        if (section.hidden || pending) return
        pending = true
        refresh.disabled = true
        status.textContent = force ? 'Refreshing hardware information…' : 'Loading saved hardware information…'
        try {
            const response = await fetch(force ? '/specs?refresh=1' : '/specs', { signal: AbortSignal.timeout(40000) })
            if (!response.ok) throw Error()
            const data = await response.json()
            if (data.collectedAt !== collectedAt) render(data)
            collectedAt = data.collectedAt
            status.textContent = 'Last collected ' + new Date(data.collectedAt).toLocaleString('en-US', {
                dateStyle: 'medium', timeStyle: 'short'
            })
        } catch {
            status.textContent = collectedAt ? 'Unable to load new information. Showing the previous snapshot.' : 'Hardware information unavailable. Select Refresh specs to retry.'
        } finally {
            pending = false
            refresh.disabled = false
        }
    }

    refresh.onclick = () => load(true)
    return { load }
})()
