const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const { graphicsKind } = require('./hardware.cjs')

const execute = promisify(execFile)
const gib = 1024 ** 3
let cached, pending, controller

const memoryTypes = {
    20: 'DDR', 21: 'DDR2', 24: 'DDR3', 26: 'DDR4',
    27: 'LPDDR', 28: 'LPDDR2', 29: 'LPDDR3', 30: 'LPDDR4',
    34: 'DDR5', 35: 'LPDDR5'
}

function upgradeAdvice(system, memory) {
    if (/ASUS/i.test(system.manufacturer) && /(?:^|[^A-Z0-9])UM535QE(?:$|[^A-Z0-9])/i.test(system.model)) {
        return {
            verified: true,
            memory: 'The manufacturer specifies 16 GB of LPDDR4X integrated on the mainboard. RAM is not a socketed upgrade.',
            storage: 'One internal M.2 2280 slot supports PCIe 3.0 ×4 NVMe storage. A compatible higher-capacity SSD can replace the installed drive. Check the exact drive compatibility before purchase.',
            source: {
                label: 'ASUS UM535QE technical specifications',
                url: 'https://www.asus.com/ca-en/laptops/for-home/zenbook/zenbook-pro-15-oled-um5500-amd-ryzen-5000-series/techspec/'
            }
        }
    }
    const lowPowerMemory = memory.devices.some(device => /^LPDDR/.test(device.type || ''))
    return {
        verified: false,
        memory: lowPowerMemory
            ? 'Low-power DDR is reported. Check the manufacturer documentation to determine whether the memory is replaceable.'
            : 'Check the motherboard or computer manual for available memory slots, supported types and maximum capacity.',
        storage: 'Check the computer manual for available storage slots, connectors, physical size and supported capacities before purchasing an upgrade.'
    }
}

function capabilities(data) {
    const cores = data.processors.reduce((sum, cpu) => sum + (cpu.cores || 0), 0)
    const memoryGiB = (data.memory.installed || data.memory.usable || 0) / gib
    const dedicated = data.graphics.find(gpu => gpu.kind === 'Dedicated')
    const vram = (dedicated?.reportedMemory || 0) / gib
    return [
        {
            title: 'Everyday work & multitasking',
            detail: cores >= 6 && memoryGiB >= 15
                ? 'A multi-core processor and ample memory are a good fit for office work, browsing, development and running several applications together.'
                : 'Everyday responsiveness depends mainly on CPU performance, available RAM and the storage drive.'
        },
        {
            title: 'Gaming & accelerated work',
            detail: dedicated
                ? 'The dedicated GPU can accelerate supported games, editing and 3D applications. Actual performance depends on settings, power limits and the workload.'
                : 'No dedicated GPU was identified. Integrated graphics are best suited to lighter graphics workloads.'
        },
        {
            title: 'Likely limits',
            detail: [
                memoryGiB > 0 && memoryGiB <= 16 ? 'Memory may become limiting with large projects, virtual machines or many heavy applications.' : null,
                vram > 0 && vram <= 4 ? 'Limited dedicated graphics memory may restrict high-resolution textures, complex 3D scenes and large AI models.' : null
            ].filter(Boolean).join(' ') || 'Use live telemetry and benchmarks to identify the limiting component for a particular workload.'
        }
    ]
}

function prepare(data) {
    if (!data.system?.model && !data.processors?.length) throw Error('Windows hardware inventory is unavailable')
    data.system ||= {}
    data.processors = data.processors || []
    if (!data.processors.length && os.cpus().length) {
        data.processors.push({ name: os.cpus()[0].model.trim(), threads: os.cpus().length })
    }
    data.memory = data.memory || { devices: [] }
    data.memory.usable ||= os.totalmem()
    data.memory.devices = (data.memory.devices || []).map(device => ({
        ...device, type: memoryTypes[device.typeCode] || null
    }))
    data.graphics = (data.graphics || []).map(gpu => ({
        ...gpu, kind: graphicsKind(gpu.name || '', data.processors)
    }))
    data.storage ||= []
    data.displays ||= []
    data.batteries ||= []
    data.upgrades = upgradeAdvice(data.system || {}, data.memory)
    data.capabilities = capabilities(data)
    data.collectedAt = Date.now()
    return data
}

async function collect(signal) {
    const source = fs.readFileSync(path.join(__dirname, '../hardware/specs.ps1'), 'utf8')
    const encoded = Buffer.from(source, 'utf16le').toString('base64')
    const { stdout } = await execute('powershell.exe', [
        '-NoProfile', '-NonInteractive', '-EncodedCommand', encoded
    ], { windowsHide: true, timeout: 35000, maxBuffer: 512 * 1024, signal })
    return prepare(JSON.parse(stdout.trim()))
}

function batteryWithSensors(data, sensors) {
    if (data.batteries.length !== 1) return data
    const battery = { ...data.batteries[0] }
    const read = pattern => sensors.find(row =>
        row.kind === 'Battery' && row.type === 'Energy' && pattern.test(row.name) &&
        Number.isFinite(row.value) && row.value > 0)?.value
    if (!Number.isFinite(battery.designMWh) || battery.designMWh <= 0) battery.designMWh = read(/^(?:Design|Designed) Capacity$/i) || null
    if (!Number.isFinite(battery.fullMWh) || battery.fullMWh <= 0) battery.fullMWh = read(/^Full(?:y)?[- ]Charged Capacity$/i) || null
    return { ...data, batteries: [battery] }
}

function refreshSnapshot(getSensors) {
    if (!pending) {
        controller = new AbortController()
        pending = collect(controller.signal).then(result => {
            cached = batteryWithSensors(result, getSensors())
            return cached
        }).finally(() => { pending = null; controller = null })
    }
    return pending
}

function initialize(getSensors = () => []) {
    return cached ? Promise.resolve(cached) : refreshSnapshot(getSensors)
}

async function get(refresh = false, getSensors = () => []) {
    if (refresh) return refreshSnapshot(getSensors)
    if (cached) return cached
    if (pending) return pending
    throw Error('Hardware inventory is unavailable. Request a refresh to retry.')
}

function shutdown() {
    controller?.abort()
}

module.exports = { initialize, get, shutdown }
