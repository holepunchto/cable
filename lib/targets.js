const reactNative = require('bare-stow-target-react-native')
const pearRuntime = require('bare-stow-target-pear-runtime')

const ios = ['ios-arm64', 'ios-arm64-simulator', 'ios-x64-simulator']
const macos = ['darwin-arm64', 'darwin-x64']
const android = ['android-arm64', 'android-arm', 'android-x64', 'android-ia32']

// A target turns the options of its entry in `cable.config.js` into how each
// core is stowed for it, how the addons and assets of every core are linked
// into the app as its resources, if they are left to it, and how both are wired
// into the app. `bare-kit` is used wherever a language supports it. A target is
// `local` if its apps run on the machine that builds them. The `dir` of a wiring
// is that of the native project, both in the app and in `out`.
const targets = {
  ios: apple('ios', ios, '.iOS(.v15)', false),
  macos: apple('macos', macos, '.macOS(.v13)', true),

  android: {
    local: false,
    wiring: [{ kind: 'gradle', cores: true, resources: ['cable-resources'], app: 'android' }],
    options(given) {
      return parse('android', given, {
        package: required,
        engine: oneOf('v8', 'quickjs')
      })
    },
    stow({ package: pkg, engine }, core) {
      return {
        target: 'bare-kit',
        language: 'kotlin',
        languageOptions: { package: `${pkg}.cable.${identifier(core)}`, platform: 'android' },
        targetOptions: { linking: 'app', engine },
        hosts: android
      }
    },
    resources({ package: pkg, engine }) {
      return [
        {
          dir: 'cable-resources',
          target: 'bare-kit',
          language: 'kotlin',
          languageOptions: { package: `${pkg}.cable`, platform: 'android' },
          targetOptions: { linking: 'app', engine },
          hosts: android
        }
      ]
    }
  },

  jvm: {
    local: true,
    wiring: [{ kind: 'gradle', cores: true, app: 'jvm' }],
    options(given) {
      return parse('jvm', given, { package: required })
    },
    stow({ package: pkg }, core) {
      return {
        target: 'bare-kit',
        language: 'kotlin',
        languageOptions: { package: `${pkg}.cable.${identifier(core)}`, platform: 'jvm' }
      }
    }
  },

  'react-native': {
    local: false,
    wiring: [
      { kind: 'npm', requires: ['react-native-bare-kit'] },
      {
        kind: 'swift',
        dir: 'ios',
        platform: '.iOS(.v15)',
        cores: false,
        resources: ['CableResources']
      },
      {
        kind: 'gradle',
        dir: 'android',
        cores: false,
        resources: ['cable-resources'],
        app: 'android'
      }
    ],
    options(given) {
      const { ios = {}, android = {}, ...rest } = given

      return {
        ...parse('react-native', rest, { package: required }),
        ios: parse('react-native', ios, { engine: oneOf('v8', 'javascriptcore') }, 'ios.'),
        android: parse('react-native', android, { engine: oneOf('v8', 'quickjs') }, 'android.')
      }
    },
    stow(options) {
      return {
        target: reactNative,
        language: 'javascript',
        targetOptions: {
          ios: { engine: options.ios.engine },
          android: { engine: options.android.engine }
        }
      }
    },
    resources(options) {
      return [
        {
          dir: 'ios/CableResources',
          target: 'bare-kit',
          language: 'swift',
          targetOptions: { linking: 'app', engine: options.ios.engine },
          hosts: ios
        },
        {
          dir: 'android/cable-resources',
          target: 'bare-kit',
          language: 'kotlin',
          languageOptions: { package: `${options.package}.cable`, platform: 'android' },
          targetOptions: { linking: 'app', engine: options.android.engine },
          hosts: android
        }
      ]
    }
  },

  pear: {
    local: true,
    wiring: [{ kind: 'npm' }],
    options(given) {
      return parse('pear', given, {})
    },
    stow() {
      return { target: pearRuntime, language: 'javascript' }
    }
  },

  python: {
    local: true,
    wiring: [{ kind: 'python' }],
    options(given) {
      return parse('python', given, {})
    },
    // The distribution is named apart from the package, which the app imports,
    // so that pip doesn't take it for one on PyPI of the same name.
    stow(options, core) {
      return {
        target: 'bare-sidecar',
        language: 'python',
        languageOptions: { distribution: `cable-${core}` }
      }
    }
  },

  node: javascript('node', 'bare-sidecar'),
  electron: javascript('electron', 'bare-sidecar'),
  bare: javascript('bare', 'bare-worker')
}

// What each target is called in what Cable prints, as opposed to its name in
// `cable.config.js`.
const titles = {
  ios: 'iOS',
  macos: 'macOS',
  android: 'Android',
  jvm: 'JVM',
  'react-native': 'React Native',
  pear: 'Pear',
  python: 'Python',
  node: 'Node.js',
  electron: 'Electron',
  bare: 'Bare'
}

exports.names = Object.keys(targets)

exports.title = function title(name) {
  return titles[name]
}

exports.get = function get(name) {
  if (!Object.hasOwn(targets, name)) {
    throw new Error(`Unknown target '${name}', expected one of ${exports.names.join(', ')}`)
  }

  return targets[name]
}

function apple(name, hosts, platform, local) {
  return {
    local,
    wiring: [{ kind: 'swift', platform, cores: true, resources: ['CableResources'] }],
    options(given) {
      return parse(name, given, { engine: oneOf('v8', 'javascriptcore') })
    },
    stow({ engine }) {
      return {
        target: 'bare-kit',
        language: 'swift',
        targetOptions: { linking: 'app', engine },
        hosts
      }
    },
    resources({ engine }) {
      return [
        {
          dir: 'CableResources',
          target: 'bare-kit',
          language: 'swift',
          targetOptions: { linking: 'app', engine },
          hosts
        }
      ]
    }
  }
}

function javascript(name, target) {
  return {
    local: true,
    wiring: [{ kind: 'npm' }],
    options(given) {
      return parse(name, given, { module: oneOf('esm', 'cjs') })
    },
    stow({ module }) {
      return { target, language: 'javascript', languageOptions: { module } }
    }
  }
}

function parse(target, given, spec, prefix = '') {
  if (typeof given !== 'object' || given === null) {
    throw new Error(`The options of target '${target}' must be an object`)
  }

  for (const key of Object.keys(given)) {
    if (!Object.hasOwn(spec, key)) {
      throw new Error(`Unknown option '${prefix}${key}' for target '${target}'`)
    }
  }

  const result = {}

  for (const [key, check] of Object.entries(spec)) {
    result[key] = check(given[key], `Option '${prefix}${key}' of target '${target}'`)
  }

  return result
}

function required(value, subject) {
  if (typeof value !== 'string' || value === '') throw new Error(`${subject} must be set`)

  return value
}

function oneOf(...values) {
  return (value = values[0], subject) => {
    if (!values.includes(value)) {
      const names = values.map((value) => `'${value}'`).join(' or ')

      throw new Error(`${subject} must be ${names}, got '${value}'`)
    }

    return value
  }
}

// Core names may hold hyphens, which Kotlin package names can't.
function identifier(core) {
  return core.replace(/-/g, '_')
}
