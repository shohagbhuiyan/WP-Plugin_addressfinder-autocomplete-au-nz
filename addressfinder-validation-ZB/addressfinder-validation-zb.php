<?php
/**
 * Plugin Name: AddressFinder Autocomplete (ZB) — AU & NZ (Auto Country)
 * Description: AddressFinder autocomplete for checkout forms (Commerce7/React-friendly) with AU/NZ auto-detection from the country field.
 * Version: 1.4.1
 * Author: Zaman Bhuiyan
 * License: GPLv2 or later
 * Text Domain: addressfinder-validation-zb
 */

if (!defined('ABSPATH')) exit;

final class ZB_AF_Plugin_Dual {
    const OPT_KEY = 'zb_af_dual_opts';
    const VER     = '1.4.1';

    public function __construct() {
        add_action('admin_init',  [$this, 'register_settings']);
        add_action('admin_menu',  [$this, 'add_settings_page']);
        add_filter('plugin_action_links_' . plugin_basename(__FILE__), [$this, 'settings_link']);
        add_action('wp_enqueue_scripts', [$this, 'enqueue_front']);
        add_action('wp_enqueue_scripts', [$this, 'enqueue_css']);
    }

    public static function defaults() {
        return [
            'api_key_au' => '',
            'api_key_nz' => '',
            'debug'      => 0,
            'selectors'  => [
                'address'  => 'input[name="address"]',
                'address2' => '',
                'suburb'   => 'input[name="suburb"]',
                'state'    => 'input[name="state"]',
                'postcode' => 'input[name="zipCode"]',
                // Commerce7 commonly: name="countryCode"
                'country'  => 'select[name="countryCode"], select[name="country"], input[name="country"], #country'
            ],
        ];
    }

    public static function opts() {
        return wp_parse_args(get_option(self::OPT_KEY, []), self::defaults());
    }

    /* ---------------- Settings ---------------- */
    public function register_settings() {
        register_setting('zb_af_dual_group', self::OPT_KEY, [
            'type'              => 'array',
            'sanitize_callback' => [$this, 'sanitize_opts'],
            'default'           => self::defaults(),
        ]);

        add_settings_section(
            'zb_af_dual_keys',
            __('API Keys & Debug', 'addressfinder-validation-zb'),
            function () {
                echo '<p>' . esc_html__('Enter your AU/NZ AddressFinder API keys. Ensure this domain is allow-listed in AddressFinder.', 'addressfinder-validation-zb') . '</p>';
            },
            'zb_af_dual'
        );

        add_settings_field('zb_af_api_key_au', __('AU API Key', 'addressfinder-validation-zb'),
            [$this, 'render_text'], 'zb_af_dual', 'zb_af_dual_keys',
            ['path' => 'api_key_au', 'placeholder' => 'AF_AU_xxxxxxxxxxxxxxxxx']
        );

        add_settings_field('zb_af_api_key_nz', __('NZ API Key', 'addressfinder-validation-zb'),
            [$this, 'render_text'], 'zb_af_dual', 'zb_af_dual_keys',
            ['path' => 'api_key_nz', 'placeholder' => 'AF_NZ_xxxxxxxxxxxxxxxxx']
        );

        add_settings_field('zb_af_debug', __('Debug logs (console.log)', 'addressfinder-validation-zb'),
            [$this, 'render_checkbox'], 'zb_af_dual', 'zb_af_dual_keys',
            ['path' => 'debug', 'label' => __('Enable frontend debugging', 'addressfinder-validation-zb')]
        );

        add_settings_section(
            'zb_af_dual_selectors',
            __('Field Selectors', 'addressfinder-validation-zb'),
            function () {
                echo '<p>' . esc_html__('Use CSS selectors. For IDs with colons, prefer [id="…"]. Comma-separate to provide fallbacks; first match wins.', 'addressfinder-validation-zb') . '</p>';
            },
            'zb_af_dual'
        );

        foreach ([
            'address'  => __('Address Line 1 selector', 'addressfinder-validation-zb'),
            'address2' => __('Address Line 2 selector (optional)', 'addressfinder-validation-zb'),
            'suburb'   => __('Suburb/City selector', 'addressfinder-validation-zb'),
            'state'    => __('State/Region selector', 'addressfinder-validation-zb'),
            'postcode' => __('Postcode selector', 'addressfinder-validation-zb'),
            'country'  => __('Country selector (must resolve to AU/NZ field)', 'addressfinder-validation-zb'),
        ] as $key => $label) {
            add_settings_field(
                'zb_af_sel_' . $key,
                $label,
                [$this, 'render_selector'],
                'zb_af_dual',
                'zb_af_dual_selectors',
                ['field' => $key]
            );
        }
    }

    public function sanitize_opts($in) {
        $out = self::defaults();
        $out['api_key_au'] = isset($in['api_key_au']) ? sanitize_text_field($in['api_key_au']) : '';
        $out['api_key_nz'] = isset($in['api_key_nz']) ? sanitize_text_field($in['api_key_nz']) : '';
        $out['debug']      = !empty($in['debug']) ? 1 : 0;

        foreach (array_keys($out['selectors']) as $k) {
            $val = isset($in['selectors'][$k]) ? $in['selectors'][$k] : '';
            $out['selectors'][$k] = is_string($val) ? sanitize_text_field($val) : '';
        }
        return $out;
    }

    public function render_text($args) {
        $opts = self::opts(); $path = $args['path'];
        printf(
            '<input type="text" class="regular-text" name="%1$s[%2$s]" value="%3$s" placeholder="%4$s" />',
            esc_attr(self::OPT_KEY),
            esc_attr($path),
            esc_attr($opts[$path]),
            isset($args['placeholder']) ? esc_attr($args['placeholder']) : ''
        );
    }

    public function render_checkbox($args) {
        $opts = self::opts(); $path = $args['path'];
        printf(
            '<label><input type="checkbox" name="%1$s[%2$s]" value="1" %3$s /> %4$s</label>',
            esc_attr(self::OPT_KEY),
            esc_attr($path),
            checked(!empty($opts[$path]), true, false),
            isset($args['label']) ? esc_html($args['label']) : ''
        );
    }

    public function render_selector($args) {
        $opts = self::opts(); $field = $args['field'];
        $val  = isset($opts['selectors'][$field]) ? $opts['selectors'][$field] : '';
        printf(
            '<input type="text" class="regular-text code" name="%1$s[selectors][%2$s]" value="%3$s" />',
            esc_attr(self::OPT_KEY),
            esc_attr($field),
            esc_attr($val)
        );
    }

    public function add_settings_page() {
        add_options_page(
            __('AddressFinder Autocomplete', 'addressfinder-validation-zb'),
            __('AddressFinder', 'addressfinder-validation-zb'),
            'manage_options',
            'zb_af_dual',
            [$this, 'settings_page']
        );
    }

    public function settings_page() {
        if (!current_user_can('manage_options')) return; ?>
        <div class="wrap">
            <h1><?php esc_html_e('AddressFinder Autocomplete (AU & NZ)', 'addressfinder-validation-zb'); ?></h1>
            <form method="post" action="options.php">
                <?php settings_fields('zb_af_dual_group'); do_settings_sections('zb_af_dual'); submit_button(); ?>
            </form>
        </div>
        <?php
    }

    public function settings_link($links) {
        $url = admin_url('options-general.php?page=zb_af_dual');
        $links[] = '<a href="' . esc_url($url) . '">' . esc_html__('Settings', 'addressfinder-validation-zb') . '</a>';
        return $links;
    }

    /* ---------------- Frontend ---------------- */
    public function enqueue_front() {
        $opts = self::opts();
        if (empty($opts['api_key_au']) && empty($opts['api_key_nz'])) return;

        wp_register_script(
            'zb-af-front-dual',
            plugins_url('assets/js/frontend.js', __FILE__),
            [],
            self::VER,
            true
        );

        $cfg = [
            'keys'      => [ 'AU' => $opts['api_key_au'], 'NZ' => $opts['api_key_nz'] ],
            'debug'     => !empty($opts['debug']),
            'selectors' => $opts['selectors'],
            'afOptions' => [
                'AU' => [ 'address_params' => ['source' => 'gnaf,paf'], 'address_metadata_params' => (object)[] ],
                'NZ' => [ 'address_params' => (object)[],               'address_metadata_params' => (object)[] ],
            ],
        ];

        wp_add_inline_script('zb-af-front-dual', 'window.ZBAF_DUAL = ' . wp_json_encode($cfg, JSON_UNESCAPED_SLASHES) . ';', 'before');
        wp_enqueue_script('zb-af-front-dual');
    }

    public function enqueue_css() {
        $rel  = 'assets/css/frontend.css';
        $path = plugin_dir_path(__FILE__) . $rel;
        $url  = plugins_url($rel, __FILE__);
        if (file_exists($path)) {
            wp_enqueue_style('zb-af-css', $url, [], self::VER);
        } else {
            wp_register_style('zb-af-css-inline', false, [], self::VER);
            wp_enqueue_style('zb-af-css-inline');
            wp_add_inline_style('zb-af-css-inline', '.af_list,.af_loader{z-index:99999!important}.af_list{max-height:320px;overflow:auto}');
        }
    }
}
new ZB_AF_Plugin_Dual();