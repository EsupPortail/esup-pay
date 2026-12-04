/**
 * Licensed to ESUP-Portail under one or more contributor license
 * agreements. See the NOTICE file distributed with this work for
 * additional information regarding copyright ownership.
 *
 * ESUP-Portail licenses this file to you under the Apache License,
 * Version 2.0 (the "License"); you may not use this file except in
 * compliance with the License. You may obtain a copy of the License at:
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
package org.esupportail.pay.web.admin;

import java.lang.reflect.Proxy;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import jakarta.persistence.EntityManager;
import jakarta.persistence.TypedQuery;
import org.esupportail.pay.domain.PayEvt;
import org.esupportail.pay.domain.PaymentExportToken;
import org.esupportail.pay.repository.PayTransactionLogRepository;
import org.esupportail.pay.security.PaymentExportCorsFilter;
import org.junit.Test;
import org.springframework.http.MediaType;
import org.springframework.data.domain.SliceImpl;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.ui.ExtendedModelMap;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;

public class PaymentExportControllerTest {

    @Test
    public void exportRequiresTheCurrentUnexpiredBearerForTheRequestedEvent() throws Exception {
        PayEvt firstEvent = new PayEvt();
        firstEvent.setId(1L);
        PayEvt secondEvent = new PayEvt();
        secondEvent.setId(2L);

        Map<Long, PayEvt> events = Map.of(1L, firstEvent, 2L, secondEvent);
        Map<PaymentExportToken.Key, PaymentExportToken> credentials = new HashMap<>();
        EntityManager entities = (EntityManager) Proxy.newProxyInstance(getClass().getClassLoader(),
            new Class<?>[]{EntityManager.class}, (proxy, method, args) -> switch (method.getName()) {
                case "find" -> (args[0] == PayEvt.class ? events : credentials).get(args[1]);
                case "merge" -> {
                    var credential = (PaymentExportToken) args[0];
                    credentials.put(credential.getKey(), credential);
                    yield credential;
                }
                case "remove" -> credentials.remove(((PaymentExportToken) args[0]).getKey());
                case "createQuery" -> exportLookup(credentials);
                default -> throw new UnsupportedOperationException(method.getName());
            });
        PayTransactionLogRepository transactions = (PayTransactionLogRepository) Proxy.newProxyInstance(
            getClass().getClassLoader(), new Class<?>[]{PayTransactionLogRepository.class},
            (proxy, method, args) -> new SliceImpl<>(List.of()));
        var controller = new PaymentExportController(transactions, new CsvController(), "https://pay.example.org/");
        ReflectionTestUtils.setField(controller, "entities", entities);
        String pluginOrigin = "https://office.example.org";
        var mvc = MockMvcBuilders.standaloneSetup(controller)
            .addFilters(new PaymentExportCorsFilter(pluginOrigin)).build();
        String path = "/api/payment-exports/1/payments.csv";

        var preflight = mvc.perform(options(path).header("Origin", pluginOrigin)
            .header("Access-Control-Request-Method", "GET")
            .header("Access-Control-Request-Headers", "authorization")).andReturn().getResponse();
        assertEquals(200, preflight.getStatus());
        assertEquals(pluginOrigin, preflight.getHeader("Access-Control-Allow-Origin"));
        assertEquals("GET", preflight.getHeader("Access-Control-Allow-Methods"));
        assertEquals("authorization", preflight.getHeader("Access-Control-Allow-Headers"));
        assertEquals(403, mvc.perform(options(path).header("Origin", "https://other.example.org")
            .header("Access-Control-Request-Method", "GET")
            .header("Access-Control-Request-Headers", "authorization")).andReturn().getResponse().getStatus());

        var first = new ExtendedModelMap();
        controller.generate(1L, () -> "alice", first, new MockHttpServletResponse());
        String bearer = (String) first.get("authorization");
        assertEquals("https://pay.example.org" + path, first.get("exportUrl"));
        assertEquals(401, mvc.perform(get(path).param("token", bearer.substring(7))).andReturn().getResponse().getStatus());
        assertEquals(401, mvc.perform(get("/api/payment-exports/2/payments.csv").header("Authorization", bearer))
            .andReturn().getResponse().getStatus());
        var download = mvc.perform(get(path).header("Authorization", bearer).header("Origin", pluginOrigin))
            .andReturn().getResponse();
        assertEquals(200, download.getStatus());
        assertEquals(pluginOrigin, download.getHeader("Access-Control-Allow-Origin"));
        assertEquals(MediaType.parseMediaType("text/csv;charset=UTF-8"),
            MediaType.parseMediaType(download.getContentType()));
        assertEquals("no-store", download.getHeader("Cache-Control"));

        var unauthorized = mvc.perform(get(path).header("Origin", pluginOrigin))
            .andReturn().getResponse();
        assertEquals(401, unauthorized.getStatus());
        assertEquals(pluginOrigin, unauthorized.getHeader("Access-Control-Allow-Origin"));
        assertEquals("Bearer", unauthorized.getHeader("WWW-Authenticate"));

        var second = new ExtendedModelMap();
        controller.generate(1L, () -> "bob", second, new MockHttpServletResponse());
        String secondBearer = (String) second.get("authorization");
        assertNotEquals(bearer, secondBearer);
        assertEquals(200, mvc.perform(get(path).header("Authorization", bearer)).andReturn().getResponse().getStatus());

        var replacement = new ExtendedModelMap();
        controller.generate(1L, () -> "alice", replacement, new MockHttpServletResponse());
        String newBearer = (String) replacement.get("authorization");
        assertNotEquals(bearer, newBearer);
        assertEquals(401, mvc.perform(get(path).header("Authorization", bearer)).andReturn().getResponse().getStatus());

        controller.revoke(1L, () -> "alice");
        assertEquals(401, mvc.perform(get(path).header("Authorization", newBearer)).andReturn().getResponse().getStatus());
        controller.generate(1L, () -> "alice", replacement, new MockHttpServletResponse());
        var aliceKey = new PaymentExportToken.Key(1L, "alice");
        credentials.put(aliceKey, new PaymentExportToken(aliceKey, credentials.get(aliceKey).getDigest(), Instant.EPOCH));
        assertEquals(200, mvc.perform(get(path).header("Authorization", secondBearer)).andReturn().getResponse().getStatus());
        assertEquals(401, mvc.perform(get(path).header("Authorization", replacement.get("authorization")))
            .andReturn().getResponse().getStatus());
    }

    private TypedQuery<?> exportLookup(Map<PaymentExportToken.Key, PaymentExportToken> credentials) {
        Map<String, Object> parameters = new HashMap<>();
        return (TypedQuery<?>) Proxy.newProxyInstance(getClass().getClassLoader(),
            new Class<?>[]{TypedQuery.class}, (proxy, method, args) -> switch (method.getName()) {
                case "setParameter" -> {
                    parameters.put((String) args[0], args[1]);
                    yield proxy;
                }
                case "setMaxResults" -> proxy;
                case "getResultList" -> credentials.entrySet().stream()
                    .filter(entry -> entry.getKey().getEventId().equals(parameters.get("eventId")))
                    .map(Map.Entry::getValue)
                    .filter(token -> token.getDigest().equals(parameters.get("digest")))
                    .filter(token -> token.getExpiresAt().isAfter((Instant) parameters.get("now")))
                    .map(token -> 1).toList();
                default -> throw new UnsupportedOperationException(method.getName());
            });
    }
}
