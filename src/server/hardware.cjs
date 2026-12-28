function graphicsKind(name = '', processors = []) {
    if (/\b(?:GeForce|Quadro|RTX|GTX|Radeon RX|Arc [AB]\d)/i.test(name)) return 'Dedicated'
    if (/Intel.*(?:UHD|Iris|HD Graphics)/i.test(name)) return 'Integrated'
    if (/Intel.*Arc.*Graphics/i.test(name) && processors.some(cpu => /Core.*Ultra/i.test(cpu.name))) return 'Integrated'
    if (/^(?:AMD )?Radeon(?:\(TM\))?(?: [0-9]{3}M)? Graphics$/i.test(name) &&
        processors.some(cpu => /Ryzen|AMD/i.test(cpu.name))) return 'Integrated'
    return 'Unspecified'
}

function graphicsVendor(kind) {
    return { GpuNvidia: 0x10de, GpuAmd: 0x1002, GpuIntel: 0x8086 }[kind]
}

function sensorKind(adapter) {
    return { 4318: 'GpuNvidia', 4098: 'GpuAmd', 32902: 'GpuIntel' }[adapter.vendor] || 'Gpu'
}

function normalizedName(name = '') {
    return String(name || '').toLowerCase().replace(/\((?:tm|r)\)/g, '').replace(/[^a-z0-9]/g, '')
}

function matchAdapter(adapters, name, vendor) {
    const candidates = vendor ? adapters.filter(gpu => gpu.vendor === vendor) : adapters
    const exact = candidates.filter(gpu => normalizedName(gpu.name) === normalizedName(name))
    if (exact.length === 1) return exact[0]
    return exact.length === 0 && candidates.length === 1 && vendor ? candidates[0] : null
}

function specificationVendor(gpu) {
    if (Number.isInteger(gpu.vendorId)) return gpu.vendorId
    if (/NVIDIA/i.test(gpu.name + ' ' + gpu.vendor)) return 0x10de
    if (/AMD|Radeon/i.test(gpu.name + ' ' + gpu.vendor)) return 0x1002
    if (/Intel/i.test(gpu.name + ' ' + gpu.vendor)) return 0x8086
    return null
}

function combineAdapters(detected, specifications, processors, fresh) {
    const adapters = detected.map(gpu => ({
        ...gpu,
        kind: graphicsKind(gpu.name, processors),
        power: fresh ? gpu.power : -1,
        usage: fresh ? gpu.usage : null,
        temp: fresh ? gpu.temp : null,
        busy: fresh && gpu.busy
    }))
    const remaining = adapters.slice()
    const inventory = specifications || []
    // PnP inventory also covers adapters that have no Windows engine counters.
    for (const [index, gpu] of inventory.entries()) {
        const vendor = specificationVendor(gpu)
        let existing = remaining.findIndex(adapter => normalizedName(adapter.name) === normalizedName(gpu.name))
        if (existing < 0 && vendor && inventory.filter(item => specificationVendor(item) === vendor).length === 1 &&
            adapters.filter(adapter => adapter.vendor === vendor).length === 1)
            existing = remaining.findIndex(adapter => adapter.vendor === vendor)
        if (existing >= 0) {
            remaining.splice(existing, 1)
            continue
        }
        adapters.push({
            id: 'spec:' + index, name: gpu.name || 'Graphics adapter', vendor,
            kind: gpu.kind || graphicsKind(gpu.name, processors),
            power: -1, usage: null, temp: null, busy: false
        })
    }
    return adapters
}

function cpuTemperature(rows) {
    const temperatures = rows.filter(row => row.kind === 'Cpu' && row.type === 'Temperature' &&
        Number.isFinite(row.value) && row.value > 0 && !/distance|tjmax|thermal limit/i.test(row.name))
    const preferred = [
        /Tctl\/Tdie|Tctl/i, /CPU Package|Core Package|^Package$/i,
        /CPU Die(?: \(average\))?|^CPU Temperature$/i, /CPU CCD/i, /Core #?\d|CPU Core|Core Max|Core Average/i
    ]
    for (const pattern of preferred) {
        const matches = temperatures.filter(row => pattern.test(row.name))
        if (matches.length) return Math.max(...matches.map(row => row.value))
    }
    return null
}

function cpuFan(rows) {
    const fans = rows.filter(row => row.type === 'Fan' && Number.isFinite(row.value))
    return fans.find(row => row.kind === 'Cooling' && /^CPU fan$/i.test(row.name))?.value
        ?? fans.find(row => /^(?:CPU(?:[ _-]?Fan)?|CPU[ _-]?OPT)(?:\s*\d+)?$/i.test(row.name))?.value
        ?? null
}

function attachGraphicsSensors(adapters, rows) {
    return rows.map(row => {
        const adapter = matchAdapter(adapters, row.device, graphicsVendor(row.kind))
        return adapter ? { ...row, adapterId: adapter.id, device: adapter.name } : row
    })
}

function graphicsMetrics(adapters, detailedRows, nvidiaReadings, systemFans) {
    const tagged = attachGraphicsSensors(adapters, detailedRows)
    const dedicatedCount = adapters.filter(gpu => gpu.kind === 'Dedicated').length
    return adapters.map(adapter => {
        const rows = tagged.filter(row => row.adapterId === adapter.id)
        const read = (type, pattern) => rows.find(row => row.type === type && pattern.test(row.name) && Number.isFinite(row.value))?.value
        const smiMatches = nvidiaReadings.filter(row => matchAdapter(adapters, row.name, 0x10de)?.id === adapter.id)
        const smi = smiMatches.length === 1 ? smiMatches[0] : {}
        const fan = read('Fan', /fan/i) ??
            (adapter.kind === 'Dedicated' && dedicatedCount === 1
                ? systemFans.find(row => row.kind === 'Cooling' && /^GPU fan$/i.test(row.name))?.value : null)
        return {
            ...adapter,
            usage: smi.usage ?? adapter.usage ?? read('Load', /^GPU Core$/i) ?? null,
            temp: smi.temp ?? adapter.temp ?? read('Temperature', /^GPU (?:Core|Edge|Temperature)$|^Temperature$/i) ?? null,
            hotspot: read('Temperature', /hot ?spot|junction/i) ?? null,
            fan: fan ?? null
        }
    })
}

function canProbeAutomatically(adapters, workRecent) {
    if (!adapters.length) return false
    if (!adapters.every(gpu => gpu.power === 0)) return false
    return adapters.every(gpu => gpu.kind === 'Integrated') || workRecent
}

module.exports = {
    graphicsKind, sensorKind, combineAdapters, cpuTemperature, cpuFan,
    attachGraphicsSensors, graphicsMetrics, canProbeAutomatically
}
