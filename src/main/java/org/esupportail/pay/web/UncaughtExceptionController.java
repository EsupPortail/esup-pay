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
package org.esupportail.pay.web;

import java.io.IOException;

import jakarta.servlet.RequestDispatcher;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.esupportail.pay.exceptions.EntityNotFoundException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.ControllerAdvice;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.servlet.ModelAndView;
import org.springframework.web.servlet.resource.NoResourceFoundException;

@ControllerAdvice
@Controller
public class UncaughtExceptionController {

	private final Logger log = LoggerFactory.getLogger(getClass());

	@Value("ESUP-PAY ${institute.name:''}")
	private String title;

	@Value("${institute.href:''}")
	private String instituteHref;

	@Value("${institute.name:''}")
	private String instituteName;

	@Value("${esup-pay.footer-html-add:''}")
	private String esupPayFooterHtmlAdd;

	@Value("${institute.logo.url:''}")
	private String instituteLogoUrl;

	@Value("${institute.logo-navbar.url:''}")
	private  String instituteLogoNavbarUrl;
	
	@ExceptionHandler(Exception.class)
	public ModelAndView handleException(HttpServletRequest request, HttpServletResponse response, Exception ex) {
		ModelAndView mav = new ModelAndView();
		addCommonModelAttributes(mav);
		mav.addObject("exceptionLocalized", ex.getLocalizedMessage());
		mav.addObject("exceptionStackTrace", ex.getStackTrace());
		String url = getFullRequestURL(request);
		if(request.getQueryString()!=null && !request.getQueryString().isEmpty()) {
			url += "?" + request.getQueryString();
		}
		mav.addObject("url", url);
		if(ex instanceof DataAccessException) {
			log.error("Request: " + url + " raised " + ex.getMessage());
			mav.setViewName("dataAccessFailure");
		} else if(ex instanceof EntityNotFoundException | ex instanceof NoResourceFoundException) {
			log.warn("Request: " + url + " raised " + ex.getMessage());
			mav.setViewName("resourceNotFound");
		} else {
			log.error("Request: " + url + " raised " + ex.getMessage(), ex);
			mav.setViewName("uncaughtException");
		}
		log.debug("Request: " + url + " raised " + ex, ex);
		response.setStatus(HttpServletResponse.SC_INTERNAL_SERVER_ERROR);
		return mav;
	}
	
	@RequestMapping(value = "/uncaughtException")
    public ModelAndView uncaughtException(HttpServletRequest request, HttpServletResponse response) throws IOException {
		ModelAndView mav = new ModelAndView();
		String url = getFullRequestURL(request);
		mav.addObject("url", url);
		addCommonModelAttributes(mav);
		log.error("Request: " + url + " raised uncaught exception ");
		response.setStatus(HttpServletResponse.SC_INTERNAL_SERVER_ERROR);
		mav.setViewName("uncaughtException");
		return mav;
	}

	private String getFullRequestURL(HttpServletRequest request) {
		Object errReqUriObj = request.getAttribute(RequestDispatcher.ERROR_REQUEST_URI);
		if (errReqUriObj != null) {
			return (String) errReqUriObj;
		}
		String url = request.getRequestURL().toString();
		if(request.getQueryString()!=null && !request.getQueryString().isEmpty()) {
			url += "?" + request.getQueryString();
		}
		return url;
	}
	

	private void addCommonModelAttributes(ModelAndView mav) {
		mav.addObject("title", title);
		mav.addObject("instituteHref", instituteHref);
		mav.addObject("instituteName", instituteName);
		mav.addObject("esupPayFooterHtmlAdd", esupPayFooterHtmlAdd);
		mav.addObject("instituteLogoUrl", instituteLogoUrl);
		mav.addObject("instituteLogoNavbarUrl", instituteLogoNavbarUrl);
	}

	@RequestMapping(value = "/resourceNotFound")
    public ModelAndView resourceNotFound(HttpServletRequest request, HttpServletResponse response) throws IOException {
		ModelAndView mav = new ModelAndView();
		String url = getFullRequestURL(request);
		mav.addObject("url", url);
		addCommonModelAttributes(mav);
		log.warn("Request: " + url + " not found");
		response.setStatus(HttpServletResponse.SC_NOT_FOUND);
		mav.setViewName("resourceNotFound");
		return mav;
	}
	
	
	
	/**
	 * Workaround : <mvc:view-controller path="/denied"/> ne fonctionne que pour du GET 
	 */
	@RequestMapping(value = "/denied")
    public String handelErrorDenied(final HttpServletResponse response) {
		 response.setContentType("text/html");
		 return "denied";
    }
	
}